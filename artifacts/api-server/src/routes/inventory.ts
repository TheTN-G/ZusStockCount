import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import {
  CreateStockAdjustmentBody,
  CreateStockAdjustmentResponse,
  ListStockMovementsQueryParams,
  ListStockMovementsResponse,
  ListStockBatchesQueryParams,
  ListStockBatchesResponse,
  UpdateStockBatchExpiryBody,
  UpdateStockBatchExpiryParams,
  UpdateStockBatchExpiryResponse,
} from "@workspace/api-zod";
import {
  db,
  productsTable,
  stockBatchesTable,
  stockMovementsTable,
  stockSectionsTable,
} from "@workspace/db";
import { requireRoles } from "../middlewares/storeUser";
import { ApiError } from "../lib/api-error";
import {
  applyInventoryDelta,
  getProduct,
  listBatches,
  listMovements,
} from "../lib/inventory";

const router: IRouter = Router();

router.get("/inventory/batches", async (req, res): Promise<void> => {
  const parsed = ListStockBatchesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const batches = await listBatches(req.storeroomId!, parsed.data);
  res.json(ListStockBatchesResponse.parse(batches));
});

router.put(
  "/inventory/batches/:batchId/expiry",
  requireRoles("owner", "admin", "supervisor"),
  async (req, res): Promise<void> => {
    const params = UpdateStockBatchExpiryParams.safeParse(req.params);
    const body = UpdateStockBatchExpiryBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    try {
      await db.transaction(async (tx) => {
        const [batch] = await tx
          .select({
            id: stockBatchesTable.id,
            productId: stockBatchesTable.productId,
            sectionId: stockBatchesTable.sectionId,
            expiryDate: stockBatchesTable.expiryDate,
          })
          .from(stockBatchesTable)
          .innerJoin(productsTable, eq(productsTable.id, stockBatchesTable.productId))
          .where(and(
            eq(stockBatchesTable.id, params.data.batchId),
            eq(productsTable.storeroomId, req.storeroomId!),
          ))
          .for("update")
          .limit(1);
        if (!batch) {
          throw new ApiError(404, "Stock batch not found in this outlet.");
        }
        const nextExpiryDate = body.data.expiryDate.toISOString().slice(0, 10);
        await tx
          .update(stockBatchesTable)
          .set({ expiryDate: nextExpiryDate })
          .where(eq(stockBatchesTable.id, batch.id));
        const previousExpiryDate = batch.expiryDate
          ? new Date(batch.expiryDate).toISOString().slice(0, 10)
          : null;
        if (previousExpiryDate !== nextExpiryDate) {
          const [section] = batch.sectionId
            ? await tx
                .select({ name: stockSectionsTable.name })
                .from(stockSectionsTable)
                .where(eq(stockSectionsTable.id, batch.sectionId))
                .limit(1)
            : [];
          await tx.insert(stockMovementsTable).values({
            productId: batch.productId,
            type: "adjustment",
            quantityDelta: 0,
            reason: `Expiry date updated · Batch #${batch.id}: ${previousExpiryDate ?? "not recorded"} → ${nextExpiryDate}`,
            actor: req.storeUser!.name,
            sectionId: batch.sectionId,
            sectionNameSnapshot: section?.name ?? null,
          });
        }
      });
      const updated = (await listBatches(req.storeroomId!)).find(
        (batch) => batch.id === params.data.batchId,
      );
      if (!updated) {
        res.status(404).json({ error: "Stock batch not found." });
        return;
      }
      res.json(UpdateStockBatchExpiryResponse.parse(updated));
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.get("/inventory/movements", async (req, res): Promise<void> => {
  const parsed = ListStockMovementsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const dateFrom = parsed.data.dateFrom ? new Date(parsed.data.dateFrom) : undefined;
  const dateTo = parsed.data.dateTo ? new Date(parsed.data.dateTo) : undefined;
  if (
    (dateFrom && !Number.isFinite(dateFrom.getTime())) ||
    (dateTo && !Number.isFinite(dateTo.getTime()))
  ) {
    res.status(400).json({ error: "Activity date filters must be valid ISO 8601 timestamps." });
    return;
  }
  if (
    dateFrom &&
    dateTo &&
    dateFrom >= dateTo
  ) {
    res.status(400).json({ error: "The start date must be on or before the end date." });
    return;
  }
  const movements = await listMovements(req.storeroomId!, parsed.data);
  res.json(ListStockMovementsResponse.parse(movements));
});

router.post(
  "/inventory/adjustments",
  requireRoles("owner", "admin", "supervisor", "staff"),
  async (req, res): Promise<void> => {
    const parsed = CreateStockAdjustmentBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const product = await getProduct(req.storeroomId!, parsed.data.productId);
    if (!product) {
      res.status(404).json({ error: "Product not found." });
      return;
    }
    if (parsed.data.batchId !== undefined) {
      if (!["owner", "admin", "supervisor"].includes(req.storeUser!.role)) {
        res.status(403).json({ error: "Only outlet managers can dispose of an expiry batch." });
        return;
      }
      if (parsed.data.quantityDelta >= 0) {
        res.status(400).json({ error: "A batch disposal must reduce stock." });
        return;
      }
    }
    try {
      const movement = await db.transaction(async (tx) =>
        applyInventoryDelta(tx, {
          productId: product.id,
          batchId: parsed.data.batchId,
          productName: product.name,
          quantityDelta: parsed.data.quantityDelta,
          reason: parsed.data.reason,
          actor: req.storeUser!.name,
          type:
            parsed.data.quantityDelta > 0 && /delivery/i.test(parsed.data.reason)
              ? "delivery"
              : "adjustment",
          sectionId: parsed.data.sectionId,
          expiryDate: parsed.data.expiryDate
            ? parsed.data.expiryDate.toISOString().slice(0, 10)
            : null,
        }),
      );
      if (!movement) {
        res.status(400).json({ error: "Quantity change must not be zero." });
        return;
      }
      res.status(201).json(CreateStockAdjustmentResponse.parse(movement));
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

export default router;
