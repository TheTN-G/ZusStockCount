import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgTransaction } from "drizzle-orm/node-postgres";
import {
  db,
  productCategoriesTable,
  productsTable,
  stockBatchesTable,
  stockMovementsTable,
  stockSectionsTable,
} from "@workspace/db";

type Transaction = NodePgTransaction<any, any>;

export async function removeUnusedDefaultProductCategories(
  tx: Transaction,
  storeroomId: number,
): Promise<void> {
  const defaults = await tx
    .select({ id: productCategoriesTable.id, key: productCategoriesTable.key })
    .from(productCategoriesTable)
    .where(and(
      eq(productCategoriesTable.storeroomId, storeroomId),
      eq(productCategoriesTable.isDefault, true),
    ));
  if (!defaults.length) return;

  const keys = defaults.map((category) => category.key);
  const usedCategories = await tx
    .select({ key: productsTable.category })
    .from(productsTable)
    .where(and(
      eq(productsTable.storeroomId, storeroomId),
      inArray(productsTable.category, keys),
    ));
  const usedKeys = new Set(usedCategories.map((category) => category.key));
  const usedIds = defaults.filter((category) => usedKeys.has(category.key)).map(({ id }) => id);
  const unusedIds = defaults.filter((category) => !usedKeys.has(category.key)).map(({ id }) => id);

  if (usedIds.length) {
    await tx
      .update(productCategoriesTable)
      .set({ isDefault: false })
      .where(inArray(productCategoriesTable.id, usedIds));
  }
  if (unusedIds.length) {
    await tx
      .delete(productCategoriesTable)
      .where(inArray(productCategoriesTable.id, unusedIds));
  }
}

export async function ensureDefaultStockSection(
  tx: Transaction,
  storeroomId: number,
) {
  let [section] = await tx
    .select()
    .from(stockSectionsTable)
    .where(
      and(
        eq(stockSectionsTable.storeroomId, storeroomId),
        eq(stockSectionsTable.isDefault, true),
      ),
    )
    .limit(1);

  if (!section) {
    const [created] = await tx
      .insert(stockSectionsTable)
      .values({
        storeroomId,
        name: "Main storage",
        isDefault: true,
      })
      .onConflictDoNothing()
      .returning();
    section = created;
  }

  if (!section) {
    [section] = await tx
      .select()
      .from(stockSectionsTable)
      .where(
        and(
          eq(stockSectionsTable.storeroomId, storeroomId),
          eq(stockSectionsTable.isDefault, true),
        ),
      )
      .limit(1);
  }

  if (!section) throw new Error("Could not initialize the outlet's main storage section.");

  await tx
    .update(productsTable)
    .set({ defaultSectionId: section.id })
    .where(
      and(
        eq(productsTable.storeroomId, storeroomId),
        isNull(productsTable.defaultSectionId),
      ),
    );

  const products = await tx
    .select({ id: productsTable.id })
    .from(productsTable)
    .where(eq(productsTable.storeroomId, storeroomId));
  const productIds = products.map(({ id }) => id);
  if (productIds.length) {
    await tx
      .update(stockBatchesTable)
      .set({ sectionId: section.id })
      .where(
        and(
          isNull(stockBatchesTable.sectionId),
          inArray(stockBatchesTable.productId, productIds),
        ),
      );
    await tx
      .update(stockMovementsTable)
      .set({
        sectionId: section.id,
        sectionNameSnapshot: section.name,
      })
      .where(
        and(
          isNull(stockMovementsTable.sectionId),
          inArray(stockMovementsTable.productId, productIds),
        ),
      );
  }

  return section;
}

export async function ensureOutletInventorySetup(
  storeroomId: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await ensureDefaultStockSection(tx, storeroomId);
  });
}

export function categoryKeyFromName(name: string): string {
  const key = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return key || "custom";
}
