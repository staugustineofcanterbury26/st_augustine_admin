type DatedEvent = { date: string; endDate?: string | null; isRecurring: boolean };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function toISODate(value: string | null | undefined): string | null {
  const m = value?.trim().match(ISO_DATE);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function localISODate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Mirrors `isArchivedEvent` in the public site (st_augustine_frontend/client/src/lib/events.ts):
 * true once more than `retentionDays` days have passed since the event's last day.
 * Archived events stay published; they are just no longer listed under "Past Events".
 */
export function isArchivedEvent(event: DatedEvent, retentionDays: number, now: Date = new Date()): boolean {
  if (retentionDays <= 0 || event.isRecurring) return false;
  const start = toISODate(event.date);
  if (!start) return false;
  const end = toISODate(event.endDate);
  const last = end && end > start ? end : start;
  return dayNumber(localISODate(now)) - dayNumber(last) > retentionDays;
}
