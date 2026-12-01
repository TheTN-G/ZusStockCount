import { and, desc, eq, inArray } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { ListActivityResponse } from "@workspace/api-zod";
import {
  db,
  catalogueEventsTable,
  deliveriesTable,
  deliveryLinesTable,
  productsTable,
  purchaseOrderEventsTable,
  purchaseOrdersTable,
  securityEventsTable,
  stockCountLinesTable,
  stockCountsTable,
  stockMovementsTable,
  suppliersTable,
} from "@workspace/db";

const router: IRouter = Router();

function iso(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function event(
  id: string,
  at: Date | string,
  actor: string,
  action: string,
  group: "deliveries" | "orders" | "stock" | "team" | "catalogue",
  detail = "",
  target: string | null = null,
) {
  return { id, at: iso(at), actor, action, group, detail, target };
}

router.get("/activity", async (req, res): Promise<void> => {
  const storeroomId = req.storeroomId!;
  const [
    movements,
    orderEvents,
    deliveries,
    counts,
    securityEvents,
    catalogueEvents,
  ] = await Promise.all([
    db
      .select({
        id: stockMovementsTable.id,
        productName: productsTable.name,
        unit: productsTable.unit,
        type: stockMovementsTable.type,
        quantityDelta: stockMovementsTable.quantityDelta,
        reason: stockMovementsTable.reason,
        actor: stockMovementsTable.actor,
        occurredAt: stockMovementsTable.occurredAt,
        sectionName: stockMovementsTable.sectionNameSnapshot,
        otherOutletName: stockMovementsTable.otherOutletName,
        transferReference: stockMovementsTable.transferReference,
      })
      .from(stockMovementsTable)
      .innerJoin(productsTable, eq(productsTable.id, stockMovementsTable.productId))
      .where(eq(productsTable.storeroomId, storeroomId))
      .orderBy(desc(stockMovementsTable.occurredAt))
      .limit(300),
    db
      .select({
        id: purchaseOrderEventsTable.id,
        orderId: purchaseOrdersTable.id,
        orderNumber: purchaseOrdersTable.orderNumber,
        supplierName: suppliersTable.name,
        actor: purchaseOrderEventsTable.actor,
        action: purchaseOrderEventsTable.action,
        note: purchaseOrderEventsTable.note,
        createdAt: purchaseOrderEventsTable.createdAt,
      })
      .from(purchaseOrderEventsTable)
      .innerJoin(
        purchaseOrdersTable,
        and(
          eq(purchaseOrdersTable.id, purchaseOrderEventsTable.orderId),
          eq(purchaseOrdersTable.storeroomId, storeroomId),
        ),
      )
      .leftJoin(suppliersTable, eq(suppliersTable.id, purchaseOrdersTable.supplierId))
      .where(eq(purchaseOrderEventsTable.storeroomId, storeroomId))
      .orderBy(desc(purchaseOrderEventsTable.createdAt))
      .limit(300),
    db
      .select({
        id: deliveriesTable.id,
        status: deliveriesTable.status,
        recordedBy: deliveriesTable.recordedBy,
        decidedBy: deliveriesTable.decidedBy,
        decisionNote: deliveriesTable.decisionNote,
        createdAt: deliveriesTable.createdAt,
        updatedAt: deliveriesTable.updatedAt,
        supplierName: suppliersTable.name,
        orderNumber: purchaseOrdersTable.orderNumber,
      })
      .from(deliveriesTable)
      .leftJoin(suppliersTable, eq(suppliersTable.id, deliveriesTable.supplierId))
      .leftJoin(purchaseOrdersTable, eq(purchaseOrdersTable.id, deliveriesTable.purchaseOrderId))
      .where(eq(deliveriesTable.storeroomId, storeroomId))
      .orderBy(desc(deliveriesTable.createdAt))
      .limit(200),
    db
      .select({
        id: stockCountsTable.id,
        scope: stockCountsTable.scope,
        countDate: stockCountsTable.countDate,
        notes: stockCountsTable.notes,
        status: stockCountsTable.status,
        createdBy: stockCountsTable.createdBy,
        completedBy: stockCountsTable.completedBy,
        createdAt: stockCountsTable.createdAt,
        completedAt: stockCountsTable.completedAt,
      })
      .from(stockCountsTable)
      .where(eq(stockCountsTable.storeroomId, storeroomId))
      .orderBy(desc(stockCountsTable.createdAt))
      .limit(200),
    ["owner", "admin", "supervisor"].includes(req.storeUser?.role ?? "")
      ? db
          .select({
            id: securityEventsTable.id,
            eventType: securityEventsTable.eventType,
            actorName: securityEventsTable.actorName,
            targetName: securityEventsTable.targetName,
            changedSections: securityEventsTable.changedSections,
            createdAt: securityEventsTable.createdAt,
          })
          .from(securityEventsTable)
          .where(eq(securityEventsTable.storeroomId, storeroomId))
          .orderBy(desc(securityEventsTable.createdAt))
          .limit(200)
      : Promise.resolve([]),
    db
      .select({
        id: catalogueEventsTable.id,
        entityType: catalogueEventsTable.entityType,
        entityName: catalogueEventsTable.entityName,
        action: catalogueEventsTable.action,
        changedFields: catalogueEventsTable.changedFields,
        actorName: catalogueEventsTable.actorName,
        createdAt: catalogueEventsTable.createdAt,
      })
      .from(catalogueEventsTable)
      .where(eq(catalogueEventsTable.storeroomId, storeroomId))
      .orderBy(desc(catalogueEventsTable.createdAt))
      .limit(300),
  ]);

  const countIds = counts.map((count) => count.id);
  const deliveryIds = deliveries.map((delivery) => delivery.id);
  const deliveryLines = deliveryIds.length
    ? await db
        .select({
          deliveryId: deliveryLinesTable.deliveryId,
          productName: deliveryLinesTable.productName,
          quantity: deliveryLinesTable.quantity,
          sectionName: deliveryLinesTable.sectionNameSnapshot,
        })
        .from(deliveryLinesTable)
        .where(inArray(deliveryLinesTable.deliveryId, deliveryIds))
    : [];
  const deliveryLinesById = new Map<number, typeof deliveryLines>();
  for (const line of deliveryLines) {
    const existing = deliveryLinesById.get(line.deliveryId) ?? [];
    existing.push(line);
    deliveryLinesById.set(line.deliveryId, existing);
  }
  const lines = countIds.length
    ? await db
        .select({
          countId: stockCountLinesTable.countId,
          productName: stockCountLinesTable.productName,
          sectionName: stockCountLinesTable.sectionNameSnapshot,
          countedQuantity: stockCountLinesTable.countedQuantity,
        })
        .from(stockCountLinesTable)
        .where(inArray(stockCountLinesTable.countId, countIds))
    : [];
  const linesByCount = new Map<number, typeof lines>();
  for (const line of lines) {
    const existing = linesByCount.get(line.countId) ?? [];
    existing.push(line);
    linesByCount.set(line.countId, existing);
  }

  const entries = [
    ...movements.map((movement) => {
      const quantity = movement.quantityDelta;
      const amount = `${quantity > 0 ? "+" : ""}${quantity} ${movement.unit}`;
      const action =
        movement.type === "delivery" || movement.type === "received"
          ? "Stock received"
          : movement.type === "count"
            ? "Stock count recorded"
            : movement.type === "transfer_in"
              ? "Stock transferred in"
              : movement.type === "transfer_out"
                ? "Stock transferred out"
                : "Stock adjusted";
      const detail = [
        movement.productName,
        amount,
        movement.sectionName || "Outlet total",
        movement.reason,
        movement.otherOutletName ? `Other outlet: ${movement.otherOutletName}` : "",
        movement.transferReference || "",
      ].filter(Boolean).join(" · ");
      return event(
        `movement:${movement.id}`,
        movement.occurredAt,
        movement.actor,
        action,
        movement.type === "delivery" ? "deliveries" : "stock",
        detail,
        movement.productName,
      );
    }),
    ...orderEvents.map((orderEvent) => {
      const label =
        orderEvent.action === "Draft created" || orderEvent.action === "Low-stock draft created"
          ? "Order drafted"
          : orderEvent.action.startsWith("Draft updated")
            ? "Order edited"
            : orderEvent.action === "Order issued"
              ? "Order issued"
              : orderEvent.action === "Order cancelled"
                ? "Order cancelled"
                : orderEvent.action === "Request approved"
                  ? "Order approved"
                  : orderEvent.action === "Request rejected"
                    ? "Order rejected"
                    : orderEvent.action === "Order fully received"
                      ? "Order fully received"
                      : orderEvent.action === "Order partially received"
                        ? "Order partly received"
                        : orderEvent.action;
      const target = orderEvent.orderNumber || `Draft #${orderEvent.orderId}`;
      const decisionReason =
        orderEvent.action === "Request approved" ||
        orderEvent.action === "Request rejected"
          ? orderEvent.note
          : null;
      return event(
        `order:${orderEvent.id}`,
        orderEvent.createdAt,
        orderEvent.actor,
        label,
        "orders",
        [orderEvent.supplierName, orderEvent.action, decisionReason]
          .filter(Boolean)
          .join(" · "),
        target,
      );
    }),
    ...deliveries.flatMap((delivery) => {
      const ref = `Delivery #${delivery.id}`;
      const lineDetail = (deliveryLinesById.get(delivery.id) ?? [])
        .map((line) => `${line.productName} ${line.quantity}${line.sectionName ? ` · ${line.sectionName}` : ""}`)
        .join(", ");
      const context = [
        delivery.supplierName,
        delivery.orderNumber ? `PO ${delivery.orderNumber}` : "",
      ].filter(Boolean).join(" · ");
      const baseDetail = [context, lineDetail, delivery.decisionNote].filter(Boolean).join(" · ");
      if (!delivery.decidedBy) {
        return [event(
          `delivery:${delivery.id}:created`,
          delivery.createdAt,
          delivery.recordedBy,
          "Delivery checked",
          "deliveries",
          [context, lineDetail, delivery.status === "pending_approval" ? "Awaiting approval" : "Recorded"].filter(Boolean).join(" · "),
          ref,
        )];
      }
      const decisionLabel =
        delivery.status === "accepted" ? "Delivery accepted"
          : delivery.status === "rejected" ? "Delivery rejected"
            : delivery.status === "returned" ? "Delivery returned"
              : "Delivery decision recorded";
      return [
        event(`delivery:${delivery.id}:created`, delivery.createdAt, delivery.recordedBy, "Delivery checked", "deliveries", [context, lineDetail].filter(Boolean).join(" · "), ref),
        event(`delivery:${delivery.id}:decision`, delivery.updatedAt, delivery.decidedBy, decisionLabel, "deliveries", baseDetail, ref),
      ];
    }),
    ...counts.map((count) => {
      const countLines = linesByCount.get(count.id) ?? [];
      const sectionNames = [...new Set(countLines.map((line) => line.sectionName).filter(Boolean))];
      const detail = [
        count.countDate,
        count.scope === "section" && sectionNames.length ? sectionNames.join(", ") : count.scope,
        `${countLines.length} product${countLines.length === 1 ? "" : "s"}`,
        count.notes,
      ].filter(Boolean).join(" · ");
      const complete = count.status === "completed" && count.completedAt;
      return event(
        `count:${count.id}`,
        complete ? count.completedAt! : count.createdAt,
        complete ? count.completedBy || count.createdBy : count.createdBy,
        complete ? "Stock counted" : "Stock count started",
        "stock",
        detail,
        `Stock count #${count.id}`,
      );
    }),
    ...securityEvents.map((securityEvent) => {
      const roleChange = securityEvent.changedSections.find(
        (item) => item.section === "role",
      );
      const changed = securityEvent.changedSections
        .filter((item) => item.section !== "role")
        .map((item) => `${item.section}: ${item.previousAccess} → ${item.newAccess}`)
        .join(", ");
      const isReset = securityEvent.eventType === "password_reset_link_created";
      const isRoleChange = securityEvent.eventType === "teammate_role_updated";
      const isCreated = securityEvent.eventType === "teammate_created";
      const isAdded = securityEvent.eventType === "teammate_added";
      return event(
        `team:${securityEvent.id}`,
        securityEvent.createdAt,
        securityEvent.actorName,
        isReset
          ? "Password reset link created"
          : isRoleChange
            ? "Teammate role changed"
            : isCreated
              ? "Teammate created"
              : isAdded
                ? "Teammate added"
                : "Staff access changed",
        "team",
        isReset
          ? `Password reset link created for ${securityEvent.targetName}`
          : roleChange
            ? isRoleChange
              ? `Role: ${roleChange.previousAccess} → ${roleChange.newAccess}`
              : `Role: ${roleChange.newAccess}`
            : changed,
        securityEvent.targetName,
      );
    }),
    ...catalogueEvents.map((catalogueEvent) => {
      const entity =
        catalogueEvent.entityType === "supplier" ? "Supplier" : "Product";
      const action =
        catalogueEvent.action === "created"
          ? `${entity} added`
          : catalogueEvent.action === "deleted"
            ? `${entity} deleted`
          : catalogueEvent.action === "archived"
            ? `${entity} archived`
            : catalogueEvent.action === "restored"
              ? `${entity} restored`
              : `${entity} updated`;
      const detail =
        catalogueEvent.action === "created"
          ? `Added fields: ${catalogueEvent.changedFields.join(", ")}`
          : catalogueEvent.action === "deleted"
            ? "Permanently deleted from the catalogue"
          : `Changed fields: ${catalogueEvent.changedFields.join(", ")}`;
      return event(
        `catalogue:${catalogueEvent.id}`,
        catalogueEvent.createdAt,
        catalogueEvent.actorName,
        action,
        "catalogue",
        detail,
        catalogueEvent.entityName,
      );
    }),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 500);

  res.json(ListActivityResponse.parse(entries));
});

export default router;
