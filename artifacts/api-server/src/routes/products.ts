import { and, eq, or } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateProductBody,
  CreateProductResponse,
  DeleteProductParams,
  GetProductParams,
  GetProductResponse,
  ListProductsQueryParams,
  ListProductsResponse,
  UpdateProductBody,
  UpdateProductParams,
  UpdateProductResponse,
} from "@workspace/api-zod";
import {
  db,
  catalogueEventsTable,
  deliveryLinesTable,
  productCategoriesTable,
  productsTable,
  purchaseOrderLinesTable,
  stockBatchesTable,
  stockCountLinesTable,
  stockMovementsTable,
  stockSectionsTable,
  stockTransfersTable,
  suppliersTable,
} from "@workspace/db";
import { ApiError } from "../lib/api-error";
import { ensureDefaultStockSection } from "../lib/catalogue-data";
import { requireRoles } from "../middlewares/storeUser";
import { applyInventoryDelta, getProduct, listProducts } from "../lib/inventory";

const router: IRouter = Router();

const productFieldLabels: Record<string, string> = {
  name: "Name",
  sku: "SKU",
  category: "Category",
  storage: "Storage",
  unit: "Unit",
  bundleUnit: "Bundle unit",
  bundleSize: "Bundle size",
  minStock: "Low-stock threshold",
  minStockUnit: "Threshold unit",
  preferredSupplierId: "Preferred supplier",
  trackExpiry: "Track expiry dates",
  minDaysLeft: "Minimum days left at delivery",
  warnDays: "Expiry warning days",
  defaultSectionId: "Default stock section",
  tempMinC: "Minimum receiving temperature",
  tempMaxC: "Maximum receiving temperature",
  handlingSop: "Handling instructions",
  active: "Active status",
};

function changedFieldNames<T extends object>(
  current: T,
  changes: Partial<T>,
  labels: Record<string, string>,
) {
  return Object.entries(changes)
    .filter(([field, value]) => !Object.is(current[field as keyof T], value))
    .map(([field]) => labels[field] ?? field);
}

function hasValidTemperatureRange(
  min: number | null | undefined,
  max: number | null | undefined,
) {
  return (min == null) === (max == null) && (min == null || max == null || min <= max);
}

router.get("/products", async (req, res): Promise<void> => {
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const products = await listProducts(req.storeroomId!, parsed.data);
  res.json(ListProductsResponse.parse(products));
});

router.post(
  "/products",
  requireRoles("owner", "admin", "supervisor"),
  async (req, res): Promise<void> => {
    const parsed = CreateProductBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    if (!hasValidTemperatureRange(parsed.data.tempMinC, parsed.data.tempMaxC)) {
      res.status(400).json({
        error: "Set both product temperature limits and keep the minimum at or below the maximum.",
      });
      return;
    }
    const product = await db.transaction(async (tx) => {
      const defaultSection = await ensureDefaultStockSection(tx, req.storeroomId!);
      const defaultSectionId = parsed.data.defaultSectionId ?? defaultSection.id;
      const { openingStock, ...productFields } = parsed.data;
      const minStockUnit = productFields.minStockUnit ?? "unit";
      if (minStockUnit === "bundle" && !productFields.bundleUnit?.trim()) {
        throw new ApiError(400, "Enter a bundle unit before setting the minimum in bundles.");
      }
      const [section] = await tx
        .select({ id: stockSectionsTable.id })
        .from(stockSectionsTable)
        .where(and(
          eq(stockSectionsTable.id, defaultSectionId),
          eq(stockSectionsTable.storeroomId, req.storeroomId!),
        ))
        .for("share")
        .limit(1);
      if (!section) throw new ApiError(400, "Choose a stock section configured for this outlet.");
      const [category] = await tx
        .select({ key: productCategoriesTable.key })
        .from(productCategoriesTable)
        .where(and(
          eq(productCategoriesTable.storeroomId, req.storeroomId!),
          eq(productCategoriesTable.key, parsed.data.category),
        ))
        .for("share")
        .limit(1);
      if (!category) throw new ApiError(400, "Choose a category configured for this outlet.");
      if (productFields.preferredSupplierId) {
        const [supplier] = await tx
          .select({ id: suppliersTable.id })
          .from(suppliersTable)
          .where(and(
            eq(suppliersTable.id, productFields.preferredSupplierId),
            eq(suppliersTable.storeroomId, req.storeroomId!),
            eq(suppliersTable.active, true),
          ))
          .for("share")
          .limit(1);
        if (!supplier) throw new ApiError(400, "Choose an active supplier from this outlet.");
      }
      if (openingStock?.sectionId != null) {
        const [openingSection] = await tx
          .select({ id: stockSectionsTable.id })
          .from(stockSectionsTable)
          .where(and(
            eq(stockSectionsTable.id, openingStock.sectionId),
            eq(stockSectionsTable.storeroomId, req.storeroomId!),
          ))
          .for("share")
          .limit(1);
        if (!openingSection) throw new ApiError(400, "Choose a stock section configured for this outlet.");
      }
      const [created] = await tx
        .insert(productsTable)
        .values({
          ...productFields,
          bundleUnit: productFields.bundleUnit?.trim() || "bundle",
          minStockUnit,
          sku: productFields.sku ?? null,
          defaultSectionId,
          storage: "ambient",
          tempMinC: parsed.data.tempMinC ?? null,
          tempMaxC: parsed.data.tempMaxC ?? null,
          handlingSop: "",
          storeroomId: req.storeroomId!,
        })
        .returning();
      await tx.insert(catalogueEventsTable).values({
        storeroomId: req.storeroomId!,
        actorName: req.storeUser!.name,
        entityType: "product",
        entityId: created.id,
        entityName: created.name,
        action: "created",
        changedFields: changedFieldNames(
          {},
          productFields,
          productFieldLabels,
        ),
      });
      if (openingStock && openingStock.quantity > 0) {
        await applyInventoryDelta(tx, {
          productId: created.id,
          productName: created.name,
          quantityDelta: openingStock.quantity,
          reason: "Opening stock",
          actor: req.storeUser!.name,
          type: "adjustment",
          expiryDate: openingStock.expiryDate
            ? openingStock.expiryDate.toISOString().slice(0, 10)
            : null,
          sectionId: openingStock.sectionId ?? defaultSectionId,
        });
      }
      return created;
    }).catch((error: unknown) => {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return null;
      }
      throw error;
    });
    if (!product) return;
    const current = await getProduct(req.storeroomId!, product.id);
    res.status(201).json(CreateProductResponse.parse(current));
  },
);

router.get("/products/:productId", async (req, res): Promise<void> => {
  const params = GetProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const product = await getProduct(req.storeroomId!, params.data.productId);
  if (!product) {
    res.status(404).json({ error: "Product not found." });
    return;
  }
  res.json(GetProductResponse.parse(product));
});

router.patch(
  "/products/:productId",
  requireRoles("owner", "admin", "supervisor"),
  async (req, res): Promise<void> => {
    const params = UpdateProductParams.safeParse(req.params);
    const body = UpdateProductBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    if (Object.keys(body.data).length === 0) {
      res.status(400).json({ error: "Provide at least one product field." });
      return;
    }
    if (body.data.defaultSectionId != null) {
      const [section] = await db
        .select({ id: stockSectionsTable.id })
        .from(stockSectionsTable)
        .where(and(
          eq(stockSectionsTable.id, body.data.defaultSectionId),
          eq(stockSectionsTable.storeroomId, req.storeroomId!),
        ))
        .limit(1);
      if (!section) {
        res.status(400).json({ error: "Choose a stock section configured for this outlet." });
        return;
      }
    }
    if (body.data.preferredSupplierId != null) {
      const [supplier] = await db
        .select({ id: suppliersTable.id })
        .from(suppliersTable)
        .where(and(
          eq(suppliersTable.id, body.data.preferredSupplierId),
          eq(suppliersTable.storeroomId, req.storeroomId!),
          eq(suppliersTable.active, true),
        ))
        .limit(1);
      if (!supplier) {
        res.status(400).json({ error: "Choose an active supplier from this outlet." });
        return;
      }
    }
    if (body.data.category !== undefined) {
      await db.transaction(async (tx) => {
        const [category] = await tx
          .select({ key: productCategoriesTable.key })
          .from(productCategoriesTable)
          .where(and(
            eq(productCategoriesTable.storeroomId, req.storeroomId!),
            eq(productCategoriesTable.key, body.data.category!),
          ))
          .for("share")
          .limit(1);
        if (!category) throw new ApiError(400, "Choose a category configured for this outlet.");
      }).catch((error: unknown) => {
        if (error instanceof ApiError) {
          res.status(error.status).json({ error: error.message });
          return;
        }
        throw error;
      });
      if (res.headersSent) return;
    }
    const [current] = await db
      .select()
      .from(productsTable)
      .where(and(
        eq(productsTable.id, params.data.productId),
        eq(productsTable.storeroomId, req.storeroomId!),
      ))
      .limit(1);
    if (!current) {
      res.status(404).json({ error: "Product not found." });
      return;
    }
    const nextBundleSize = body.data.bundleSize ?? current.bundleSize;
    const nextBundleUnit = body.data.bundleUnit ?? current.bundleUnit;
    const nextMinStockUnit = body.data.minStockUnit ?? current.minStockUnit;
    if (nextMinStockUnit === "bundle" && !nextBundleUnit.trim()) {
      res.status(400).json({ error: "Enter a bundle unit before setting the minimum in bundles." });
      return;
    }
    if (nextBundleSize <= 0) {
      res.status(400).json({ error: "Bundle size must be greater than zero." });
      return;
    }
    const nextTempMinC =
      body.data.tempMinC === undefined ? current.tempMinC : body.data.tempMinC;
    const nextTempMaxC =
      body.data.tempMaxC === undefined ? current.tempMaxC : body.data.tempMaxC;
    if (!hasValidTemperatureRange(nextTempMinC, nextTempMaxC)) {
      res.status(400).json({
        error: "Set both product temperature limits and keep the minimum at or below the maximum.",
      });
      return;
    }
    const updated = await db.transaction(async (tx) => {
      const [lockedCurrent] = await tx
        .select()
        .from(productsTable)
        .where(and(
          eq(productsTable.id, params.data.productId),
          eq(productsTable.storeroomId, req.storeroomId!),
        ))
        .for("update")
        .limit(1);
      if (!lockedCurrent) return null;
      const changedFields = changedFieldNames(
        lockedCurrent,
        body.data,
        productFieldLabels,
      );
      const [saved] = await tx
        .update(productsTable)
        .set(body.data)
        .where(and(
          eq(productsTable.id, params.data.productId),
          eq(productsTable.storeroomId, req.storeroomId!),
        ))
        .returning({ id: productsTable.id, name: productsTable.name });
      if (!saved) return null;
      if (changedFields.length) {
        await tx.insert(catalogueEventsTable).values({
          storeroomId: req.storeroomId!,
          actorName: req.storeUser!.name,
          entityType: "product",
          entityId: saved.id,
          entityName: saved.name,
          action:
            body.data.active === false && lockedCurrent.active
              ? "archived"
              : body.data.active === true && !lockedCurrent.active
                ? "restored"
                : "updated",
          changedFields,
        });
      }
      return saved;
    });
    if (!updated) {
      res.status(404).json({ error: "Product not found." });
      return;
    }
    const product = await getProduct(req.storeroomId!, updated.id);
    res.json(UpdateProductResponse.parse(product));
  },
);

router.delete(
  "/products/:productId",
  requireRoles("owner", "admin", "supervisor"),
  async (req, res): Promise<void> => {
    const params = DeleteProductParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const conflictMessage =
      "This product has stock or transaction history. Deactivate it in Edit product to keep its records.";
    try {
      await db.transaction(async (tx) => {
        const [product] = await tx
          .select()
          .from(productsTable)
          .where(
            and(
              eq(productsTable.id, params.data.productId),
              eq(productsTable.storeroomId, req.storeroomId!),
            ),
          )
          .for("update")
          .limit(1);
        if (!product) throw new ApiError(404, "Product not found in this outlet.");

        const [batch] = await tx
          .select({ id: stockBatchesTable.id })
          .from(stockBatchesTable)
          .where(eq(stockBatchesTable.productId, product.id))
          .limit(1);
        const [movement] = await tx
          .select({ id: stockMovementsTable.id })
          .from(stockMovementsTable)
          .where(eq(stockMovementsTable.productId, product.id))
          .limit(1);
        const [countLine] = await tx
          .select({ id: stockCountLinesTable.id })
          .from(stockCountLinesTable)
          .where(eq(stockCountLinesTable.productId, product.id))
          .limit(1);
        const [deliveryLine] = await tx
          .select({ id: deliveryLinesTable.id })
          .from(deliveryLinesTable)
          .where(eq(deliveryLinesTable.productId, product.id))
          .limit(1);
        const [orderLine] = await tx
          .select({ id: purchaseOrderLinesTable.id })
          .from(purchaseOrderLinesTable)
          .where(eq(purchaseOrderLinesTable.productId, product.id))
          .limit(1);
        const [transfer] = await tx
          .select({ id: stockTransfersTable.id })
          .from(stockTransfersTable)
          .where(
            or(
              eq(stockTransfersTable.sourceProductId, product.id),
              eq(stockTransfersTable.destinationProductId, product.id),
            ),
          )
          .limit(1);

        if (batch || movement || countLine || deliveryLine || orderLine || transfer) {
          throw new ApiError(409, conflictMessage);
        }

        await tx.insert(catalogueEventsTable).values({
          storeroomId: req.storeroomId!,
          actorName: req.storeUser!.name,
          entityType: "product",
          entityId: product.id,
          entityName: product.name,
          action: "deleted",
          changedFields: ["Product"],
        });
        await tx
          .delete(productsTable)
          .where(
            and(
              eq(productsTable.id, product.id),
              eq(productsTable.storeroomId, req.storeroomId!),
            ),
          );
      });
    } catch (error) {
      if (error instanceof ApiError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "23503"
      ) {
        res.status(409).json({ error: conflictMessage });
        return;
      }
      throw error;
    }

    res.status(204).end();
  },
);

export default router;
