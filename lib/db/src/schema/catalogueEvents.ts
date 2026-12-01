import { index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { storeroomsTable } from "./storerooms";

export const catalogueEventsTable = pgTable(
  "catalogue_events",
  {
    id: serial("id").primaryKey(),
    storeroomId: integer("storeroom_id")
      .notNull()
      .references(() => storeroomsTable.id, { onDelete: "cascade" }),
    actorName: text("actor_name").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    entityName: text("entity_name").notNull(),
    action: text("action").notNull(),
    changedFields: jsonb("changed_fields").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    storeroomCreatedIdx: index("catalogue_events_storeroom_created_idx").on(
      table.storeroomId,
      table.createdAt,
    ),
  }),
);

export const insertCatalogueEventSchema = createInsertSchema(
  catalogueEventsTable,
).omit({ id: true, createdAt: true });
export type InsertCatalogueEvent = z.infer<typeof insertCatalogueEventSchema>;
export type CatalogueEventRecord = typeof catalogueEventsTable.$inferSelect;
