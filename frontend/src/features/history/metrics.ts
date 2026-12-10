import type { EnergyDayDto, EnergyToday, IsoDate, OutageRecord } from '@/api/types';
import { addDays, isoAt } from '@/lib/dates';

export const METRICS = ['production', 'export', 'income', 'outage'] as const;
export type Metric = (typeof METRICS)[number];

export function exportForDate(
  date: IsoDate,
  today: IsoDate,
  day: EnergyDayDto | undefined,
  todayTotals: EnergyToday | null,
): number | null {
  if (date === today) return todayTotals?.exportKwh ?? null;
  return day?.missing === false ? day.exportKwh : null;
}

export function outageSpan(date: IsoDate, outage: OutageRecord, observedAt: number) {
  const midnight = Date.parse(isoAt(date, 0));
  const a = Math.max(midnight, Date.parse(outage.start));
  const b = Math.min(
    midnight + 86_400_000,
    observedAt,
    outage.end === null ? observedAt : Date.parse(outage.end),
  );
  return b > a ? { start: a, end: b, s: (a - midnight) / 3_600_000, e: (b - midnight) / 3_600_000 } : null;
}

/** Duration inside one plant day, clipped to the observation instant. Union overlapping records. */
export function outageHours(
  date: IsoDate,
  outages: readonly OutageRecord[],
  observedAt: number,
  hasCoverage: boolean,
): number | null {
  const start = Date.parse(isoAt(date, 0));
  const end = Math.min(Date.parse(isoAt(addDays(date, 1), 0)), observedAt);
  if (!(end > start)) return null;
  const spans = outages
    .map((o) => outageSpan(date, o, observedAt))
    .filter((span) => span !== null)
    .sort((a, b) => a.start - b.start);
  let total = 0;
  let through = start;
  for (const { start: a, end: b } of spans) {
    total += Math.max(0, b - Math.max(a, through));
    through = Math.max(through, b);
  }
  return total || hasCoverage ? total / 3_600_000 : null;
}
