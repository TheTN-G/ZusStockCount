import { and, eq } from "drizzle-orm";
import { db, stockCountsTable } from "@workspace/db";
import { ObjectStorageService } from "./objectStorage";

const WORKBOOK_RETENTION_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const objectStorage = new ObjectStorageService();

function getWorkbookCountIds(objectPath: string): {
  storeroomId: number;
  countId: number;
} | undefined {
  const match = objectPath.match(
    /^\/objects\/count-workbooks\/(\d+)\/(\d+)\/[0-9a-f-]{36}\.xlsx$/i,
  );
  if (!match) return undefined;
  const storeroomId = Number(match[1]);
  const countId = Number(match[2]);
  if (!Number.isSafeInteger(storeroomId) || !Number.isSafeInteger(countId)) {
    return undefined;
  }
  return { storeroomId, countId };
}

export async function cleanupAbandonedCountWorkbooks(
  now = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - WORKBOOK_RETENTION_MS);
  const candidates = await objectStorage.listOldStockCountWorkbooks(cutoff);
  let deletedCount = 0;

  for (const objectPath of candidates) {
    const ids = getWorkbookCountIds(objectPath);
    if (!ids) continue;

    await db.transaction(async (tx) => {
      // Serialize cleanup with submission so an in-flight completion cannot
      // attach a workbook after the cleanup has checked its database reference.
      await tx
        .select({ id: stockCountsTable.id })
        .from(stockCountsTable)
        .where(
          and(
            eq(stockCountsTable.id, ids.countId),
            eq(stockCountsTable.storeroomId, ids.storeroomId),
          ),
        )
        .for("update");

      const [reference] = await tx
        .select({ id: stockCountsTable.id })
        .from(stockCountsTable)
        .where(eq(stockCountsTable.workbookObjectPath, objectPath))
        .limit(1);
      if (reference) return;

      await objectStorage.deleteObject(objectPath);
      deletedCount += 1;
    });
  }

  return deletedCount;
}

export function startCountWorkbookCleanup(
  logger: { info: (data: object, message: string) => void; warn: (data: object, message: string) => void },
): void {
  const runCleanup = () => {
    void cleanupAbandonedCountWorkbooks()
      .then((deletedCount) => {
        if (deletedCount > 0) {
          logger.info({ deletedCount }, "Removed abandoned stock-count workbooks");
        }
      })
      .catch((err: unknown) => {
        logger.warn({ err }, "Could not clean up abandoned stock-count workbooks");
      });
  };

  runCleanup();
  const timer = setInterval(runCleanup, CLEANUP_INTERVAL_MS);
  timer.unref();
}
