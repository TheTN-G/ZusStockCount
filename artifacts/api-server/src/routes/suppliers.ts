import { and, asc, eq, ne } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateSupplierBody,
  CreateSupplierResponse,
  ListSuppliersResponse,
  UpdateSupplierBody,
  UpdateSupplierParams,
  UpdateSupplierResponse,
} from "@workspace/api-zod";
import { catalogueEventsTable, db, suppliersTable } from "@workspace/db";
import { requireRoles } from "../middlewares/storeUser";

const router: IRouter = Router();

const supplierFieldLabels: Record<string, string> = {
  name: "Name",
  contactName: "Contact name",
  phone: "Phone",
  email: "Email",
  notes: "Notes",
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

router.get("/suppliers", async (req, res): Promise<void> => {
  const suppliers = await db
    .select()
    .from(suppliersTable)
    .where(eq(suppliersTable.storeroomId, req.storeroomId!))
    .orderBy(asc(suppliersTable.name));
  res.json(ListSuppliersResponse.parse(suppliers));
});

router.post(
  "/suppliers",
  requireRoles("owner", "admin", "supervisor"),
  async (req, res): Promise<void> => {
    const body = CreateSupplierBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const name = body.data.name.trim();
    if (!name) {
      res.status(400).json({ error: "Supplier name cannot be blank." });
      return;
    }
    const [duplicate] = await db
      .select({ id: suppliersTable.id })
      .from(suppliersTable)
      .where(and(
        eq(suppliersTable.storeroomId, req.storeroomId!),
        eq(suppliersTable.name, name),
      ))
      .limit(1);
    if (duplicate) {
      res.status(409).json({ error: "A supplier with this name already exists in this outlet." });
      return;
    }
    const supplier = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(suppliersTable)
        .values({
          ...body.data,
          name,
          contactName: body.data.contactName?.trim() || null,
          phone: body.data.phone?.trim() || null,
          email: body.data.email?.trim().toLowerCase() || null,
          notes: body.data.notes?.trim() || null,
          storeroomId: req.storeroomId!,
        })
        .returning();
      await tx.insert(catalogueEventsTable).values({
        storeroomId: req.storeroomId!,
        actorName: req.storeUser!.name,
        entityType: "supplier",
        entityId: created.id,
        entityName: created.name,
        action: "created",
        changedFields: changedFieldNames({}, body.data, supplierFieldLabels),
      });
      return created;
    });
    res.status(201).json(CreateSupplierResponse.parse(supplier));
  },
);

router.patch(
  "/suppliers/:supplierId",
  requireRoles("owner", "admin", "supervisor"),
  async (req, res): Promise<void> => {
    const params = UpdateSupplierParams.safeParse(req.params);
    const body = UpdateSupplierBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    if (!Object.keys(body.data).length) {
      res.status(400).json({ error: "Provide at least one supplier field." });
      return;
    }
    const [existing] = await db
      .select({ id: suppliersTable.id })
      .from(suppliersTable)
      .where(and(
        eq(suppliersTable.id, params.data.supplierId),
        eq(suppliersTable.storeroomId, req.storeroomId!),
      ))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Supplier not found." });
      return;
    }
    const changes = {
      ...body.data,
      ...(body.data.name !== undefined ? { name: body.data.name.trim() } : {}),
      ...(body.data.contactName !== undefined ? { contactName: body.data.contactName?.trim() || null } : {}),
      ...(body.data.phone !== undefined ? { phone: body.data.phone?.trim() || null } : {}),
      ...(body.data.email !== undefined ? { email: body.data.email?.trim().toLowerCase() || null } : {}),
      ...(body.data.notes !== undefined ? { notes: body.data.notes?.trim() || null } : {}),
    };
    if (changes.name === "") {
      res.status(400).json({ error: "Supplier name cannot be blank." });
      return;
    }
    if (changes.name !== undefined) {
      const [duplicate] = await db
        .select({ id: suppliersTable.id })
        .from(suppliersTable)
        .where(and(
          eq(suppliersTable.storeroomId, req.storeroomId!),
          eq(suppliersTable.name, changes.name),
          ne(suppliersTable.id, params.data.supplierId),
        ))
        .limit(1);
      if (duplicate) {
        res.status(409).json({ error: "A supplier with this name already exists in this outlet." });
        return;
      }
    }
    const updated = await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(suppliersTable)
        .where(and(
          eq(suppliersTable.id, params.data.supplierId),
          eq(suppliersTable.storeroomId, req.storeroomId!),
        ))
        .for("update")
        .limit(1);
      if (!current) return null;
      const changedFields = changedFieldNames(
        current,
        changes,
        supplierFieldLabels,
      );
      const [saved] = await tx
        .update(suppliersTable)
        .set(changes)
        .where(and(
          eq(suppliersTable.id, params.data.supplierId),
          eq(suppliersTable.storeroomId, req.storeroomId!),
        ))
        .returning();
      if (!saved) return null;
      if (changedFields.length) {
        await tx.insert(catalogueEventsTable).values({
          storeroomId: req.storeroomId!,
          actorName: req.storeUser!.name,
          entityType: "supplier",
          entityId: saved.id,
          entityName: saved.name,
          action:
            changes.active === false && current.active
              ? "archived"
              : changes.active === true && !current.active
                ? "restored"
                : "updated",
          changedFields,
        });
      }
      return saved;
    });
    if (!updated) {
      res.status(404).json({ error: "Supplier not found." });
      return;
    }
    res.json(UpdateSupplierResponse.parse(updated));
  },
);

export default router;
