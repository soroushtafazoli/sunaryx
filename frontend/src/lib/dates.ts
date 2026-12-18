import { plantSite } from './market';
import type { IsoDate, IsoDateTime } from '@/api/types';

export const TZ = plantSite.zone;
const minutes = Math.abs(plantSite.minutes);
export const plantOffset =
  (plantSite.minutes < 0 ? '-' : '+') +
  String(Math.floor(minutes / 60)).padStart(2, '0') +
  ':' +
  String(minutes % 60).padStart(2, '0');

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day (plant time) a moment falls on, "yyyy-MM-dd". */
export function tehranDate(d: Date): IsoDate {
  return dayFormatter.format(d);
}

/** A Date anchored at 12:00 UTC of the given day, so day arithmetic never crosses midnight. */
export function dayAnchor(date: IsoDate): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function addDays(date: IsoDate, n: number): IsoDate {
  const d = dayAnchor(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Days from `a` to `b` (positive when b is later). */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return Math.round((dayAnchor(b).getTime() - dayAnchor(a).getTime()) / 864e5);
}

/** Local hour-of-day (0–24, fractional) → ISO timestamp with the plant offset. */
export function isoAt(date: IsoDate, hours: number): IsoDateTime {
  const totalSeconds = Math.round(hours * 3600);
  const h = Math.floor(totalSeconds / 3600) % 24;
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date}T${p(h)}:${p(m)}:${p(s)}${plantOffset}`;
}

/** Fractional local hour-of-day taken from the wall-clock part of an ISO timestamp ("…T16:30:00+03:30" → 16.5). */
export function hourOfDay(iso: IsoDateTime): number {
  const m = /T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(iso);
  if (!m) return NaN;
  return Number(m[1]) + Number(m[2]) / 60 + Number(m[3] ?? 0) / 3600;
}

/** The plant’s current wall-clock hour (0–24, fractional). */
export function tehranHourNow(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') + get('minute') / 60;
}
