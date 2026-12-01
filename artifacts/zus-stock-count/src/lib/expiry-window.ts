import { classifyExpiryDate } from "./expiry-status";

export type ExpiryRadarBatch = {
  quantity: number;
  expiryDate?: string | null;
  warnDays?: number;
};

export function filterExpiryRadarBatches<T extends ExpiryRadarBatch>(
  batches: readonly T[],
  now = new Date(),
): T[] {
  return batches.filter((batch) => {
    return (
      batch.quantity > 0 &&
      classifyExpiryDate(batch.expiryDate, now, batch.warnDays ?? 3) === "soon"
    );
  });
}
