export type ExpiryStatus = 'expired' | 'soon' | 'no_date' | 'ok';

function malaysiaDateKey(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function classifyExpiryDate(
  expiryDate?: string | null,
  now = new Date(),
  warnDays = 3,
): ExpiryStatus {
  const day = expiryDate?.slice(0, 10);
  if (!day) return 'no_date';
  const today = malaysiaDateKey(now);
  if (day < today) return 'expired';
  const remainingDays = Math.floor(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  return remainingDays <= Math.max(0, Math.floor(warnDays)) ? 'soon' : 'ok';
}
