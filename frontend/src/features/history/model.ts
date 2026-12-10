import type { EnergyDayDto, EnergyToday, IsoDate, OutageRecord, PlantProfile } from '@/api/types';
import { addDays, dayAnchor, isoAt } from '@/lib/dates';
import { calendarParts, weekStartDay } from '@/lib/format';
import { clearSkyDayKwh } from '@/lib/sun';
import type { Lang } from '@/settings/types';
import { exportForDate, outageHours, outageSpan } from './metrics';

// The history page's arithmetic: which days a period covers (in the reader's calendar — Jalali for Persian),
// one row per day, and the sums the KPIs, bars, calendar and table show. Pure functions; the components format.

export type Period = 'day' | 'week' | 'month' | 'year';
export const PERIODS: readonly Period[] = ['day', 'week', 'month', 'year'];

/** data = a daily record · missing = monitored but the cloud had no record · before = earlier than monitoring · future */
export type DayStatus = 'data' | 'missing' | 'before' | 'future';

export interface DayRow {
  date: IsoDate;
  status: DayStatus;
  today: boolean;
  prod: number;
  sold: number | null;
  imp: number;
  use: number;
  chg: number;
  dis: number;
  /** Energy a clear sky would give that day (kWh) — the dotted mark on the bars. */
  clear: number;
  outages: OutageRecord[];
  outageHours: number | null;
}

export interface Ctx {
  lang: Lang;
  today: IsoDate;
  todayUntil: number | null;
  kwp: number;
  profile: PlantProfile;
  monitoringStart: IsoDate | null;
  outageCoverageStart?: IsoDate;
  observedAt?: number;
  /** Legacy sources can substitute zero for absent live counters and absent daily export. */
  ambiguousCounters?: boolean;
}

const cal = (lang: Lang, date: IsoDate) => calendarParts(lang, dayAnchor(date));

/** Calendar year / month of a date in the reader's calendar. */
export const calOf = cal;

export function startOfWeek(lang: Lang, date: IsoDate): IsoDate {
  const dow = dayAnchor(date).getUTCDay();
  return addDays(date, -((dow - weekStartDay(lang) + 7) % 7));
}

/** The first and last day of the period that contains `anchor`. */
export function periodBounds(period: Period, anchor: IsoDate, lang: Lang): [IsoDate, IsoDate] {
  if (period === 'day') return [anchor, anchor];
  if (period === 'week') {
    const s = startOfWeek(lang, anchor);
    return [s, addDays(s, 6)];
  }
  const c = cal(lang, anchor);
  const same = (d: IsoDate) => {
    const k = cal(lang, d);
    return k.y === c.y && (period === 'year' || k.m === c.m);
  };
  let s = anchor;
  let e = anchor;
  while (same(addDays(s, -1))) s = addDays(s, -1);
  while (same(addDays(e, 1))) e = addDays(e, 1);
  return [s, e];
}

export function datesBetween(from: IsoDate, to: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const num = (v: number | null) => v ?? 0;

/** One row per date in [from, to]. Today's row uses the live counters, since the daily record only closes at midnight. */
export function buildRows(
  from: IsoDate,
  to: IsoDate,
  days: EnergyDayDto[],
  outages: OutageRecord[],
  todayTotals: EnergyToday | null,
  c: Ctx,
): DayRow[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const observedAt = c.observedAt ?? Date.parse(isoAt(c.today, c.todayUntil ?? 0));
  return datesBetween(from, to).map((date): DayRow => {
    const isToday = date === c.today;
    const rec = byDate.get(date);
    const exported = exportForDate(date, c.today, rec, todayTotals);
    const dailyOutages = outages.filter((o) => outageSpan(date, o, observedAt) !== null);
    const base: DayRow = {
      date,
      status: 'data',
      today: isToday,
      prod: 0,
      sold: c.ambiguousCounters && exported === 0 ? null : exported,
      imp: 0,
      use: 0,
      chg: 0,
      dis: 0,
      clear: 0,
      outages: dailyOutages,
      outageHours: outageHours(
        date,
        dailyOutages,
        observedAt,
        !!c.outageCoverageStart && date >= c.outageCoverageStart,
      ),
    };
    if (date > c.today) return { ...base, status: 'future' };
    if (c.monitoringStart === null || date < c.monitoringStart) return { ...base, status: 'before' };
    const clear = clearSkyDayKwh(date, c.kwp, c.profile, isToday ? (c.todayUntil ?? 0) : 24);
    if (
      isToday &&
      todayTotals &&
      c.todayUntil !== null &&
      (!c.ambiguousCounters || todayTotals.productionKwh !== 0)
    ) {
      return {
        ...base,
        prod: todayTotals.productionKwh,
        imp: todayTotals.importKwh,
        use: todayTotals.consumptionKwh,
        chg: todayTotals.chargeKwh,
        dis: todayTotals.dischargeKwh,
        clear,
      };
    }
    // The daily Solarman mapper leaves production absent when it has no generation measurement.
    if (isToday || !rec || rec.missing || rec.productionKwh === null)
      return { ...base, status: 'missing', clear };
    return {
      ...base,
      prod: rec.productionKwh,
      imp: num(rec.importKwh),
      use: num(rec.consumptionKwh),
      chg: num(rec.chargeKwh),
      dis: num(rec.dischargeKwh),
      clear,
    };
  });
}

export const hasData = (r: DayRow) => r.status === 'data';

export interface Agg {
  /** Days with data / all days in the span. */
  n: number;
  m: number;
  prod: number;
  clear: number;
  sold: number | null;
  imp: number;
  use: number;
  outages: OutageRecord[];
  outageMinutes: number;
  outageHoursKnown: boolean;
  fromBatteryKwh: number;
  missing: DayRow[];
  before: number;
  today: boolean;
  /** Best finished day. */
  best: DayRow | null;
}

export function aggregate(rows: DayRow[]): Agg {
  const a: Agg = {
    n: 0,
    m: rows.length,
    prod: 0,
    clear: 0,
    sold: null,
    imp: 0,
    use: 0,
    outages: [],
    outageMinutes: 0,
    outageHoursKnown: false,
    fromBatteryKwh: 0,
    missing: [],
    before: 0,
    today: false,
    best: null,
  };
  const counted = new Set<number>();
  for (const r of rows) {
    if (r.status === 'missing') a.missing.push(r);
    if (r.status === 'before') a.before += 1;
    if (r.sold !== null) a.sold = (a.sold ?? 0) + r.sold;
    a.outageMinutes += (r.outageHours ?? 0) * 60;
    a.outageHoursKnown ||= r.outageHours !== null;
    for (const o of r.outages) {
      if (!counted.has(o.id)) a.outages.push(o);
      counted.add(o.id);
      if (o.start.slice(0, 10) === r.date) a.fromBatteryKwh += o.batteryKwh;
    }
    if (!hasData(r)) continue;
    a.n += 1;
    a.prod += r.prod;
    a.clear += r.clear;
    a.imp += r.imp;
    a.use += r.use;
    if (r.today) a.today = true;
    if (!r.today && (!a.best || r.prod > a.best.prod)) a.best = r;
  }
  return a;
}

/** Share of home use not bought (0–100); 0 while nothing was used. */
export const selfSufficiencyPct = (a: Agg) => (a.use > 0.1 ? ((a.use - a.imp) / a.use) * 100 : 0);

/** Round up to a tidy chart maximum. */
export function niceMax(v: number): number {
  const steps = [
    5, 10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000,
  ];
  return steps.find((x) => x >= v * 1.02) ?? Math.ceil(v / 500) * 500;
}

export const gridDivisions = (max: number) => [4, 3, 5, 2].find((d) => Number.isInteger(max / d)) ?? 4;

export interface MonthGroup {
  /** First day of the month in the reader's calendar. */
  first: IsoDate;
  year: number;
  month: number;
  /** Every day of the month up to today. */
  rows: DayRow[];
}

/** The rows of a calendar year, grouped by month of the reader's calendar. */
export function groupByMonth(rows: DayRow[], lang: Lang): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const r of rows) {
    const c = cal(lang, r.date);
    const last = groups[groups.length - 1];
    if (last && last.year === c.y && last.month === c.m) last.rows.push(r);
    else groups.push({ first: r.date, year: c.y, month: c.m, rows: [r] });
  }
  return groups;
}

/** The next/previous anchor when stepping through a period. */
export function step(period: Period, anchor: IsoDate, dir: -1 | 1, lang: Lang): IsoDate {
  const [s, e] = periodBounds(period, anchor, lang);
  return dir < 0 ? addDays(s, -1) : addDays(e, 1);
}

/** Heat-calendar shade (0.18–1) for a day's production. */
export const heatLevel = (kwh: number) =>
  kwh < 8 ? 0.18 : kwh < 16 ? 0.38 : kwh < 24 ? 0.58 : kwh < 30 ? 0.78 : 1;
