import { plantSite } from '@/lib/market';
import type {
  AlarmDto,
  AlarmSeverity,
  EnergyDayDto,
  GapDto,
  GridState,
  IsoDate,
  IsoDateTime,
  OutageRecord,
} from '@/api/types';
import { addDays, isoAt } from '@/lib/dates';
import { isHeavy, ranShort } from '@/features/battery/model';

// What the devices page lists as "events": inverter alarms (from the cloud), outages and data gaps (derived by
// Sunaryx from the 5-minute data), days the cloud had no record for, and two notices (string imbalance, tariff).

export const EVENT_CATEGORIES = ['grid', 'vendor', 'telemetry', 'analytics'] as const;
export const EVENT_SEVERITIES = ['fault', 'warning', 'info'] as const satisfies readonly AlarmSeverity[];
export const EVENT_STATUSES = ['active', 'history', 'unknown'] as const;
export type EventCat = (typeof EVENT_CATEGORIES)[number];
export type EventStatus = (typeof EVENT_STATUSES)[number];

export type EventBody =
  | { kind: 'alarm'; alarm: AlarmDto }
  | { kind: 'outage'; outage: OutageRecord }
  | { kind: 'short'; outage: OutageRecord }
  | { kind: 'heavy'; outage: OutageRecord }
  | { kind: 'gap'; minutes: number; from: IsoDateTime; to: IsoDateTime }
  | { kind: 'missing'; from: IsoDate; to: IsoDate; days: number }
  | { kind: 'strings'; gapPct: number }
  | { kind: 'tariff'; price: number };

export type EventItem = {
  id: string;
  /** Sort key and the time shown ("Today, 14:20"). */
  at: IsoDateTime;
  cat: EventCat;
  severity: AlarmSeverity;
  status: EventStatus;
} & EventBody;

export interface EventInput {
  alarms: AlarmDto[];
  outages: OutageRecord[];
  /** Data gaps of today (from the frames). */
  gaps: GapDto[];
  /** Daily records of the recent past, to find days without data. */
  days: EnergyDayDto[];
  monitoringStart: IsoDate | null;
  /** PV2's shortfall against PV1 today (%), 0 while balanced. */
  stringGapPct: number;
  tariffConfirmed: boolean;
  tariff: number;
  exp: boolean;
  reservePct: number;
  today: IsoDate;
  /** Null if the current grid observation is unavailable or stale. */
  gridState: GridState | null;
  observedAt: IsoDateTime | null;
  alarmsUncertain: boolean;
}

/** Share (%) by which string PV2 trails PV1 over the day so far; 0 while they match or there is too little to say. */
export function stringGap(pv1: number | null, pv2: number | null): number {
  if (pv1 === null || pv2 === null || pv1 <= 0.3) return 0;
  return Math.max(0, ((pv1 - pv2) / pv1) * 100);
}

export const STRING_WARN_PCT = 3;

/** Gap of each recent day's strings (%), or null when the source has no per-string daily data. */
export function stringGaps(days: EnergyDayDto[]): (number | null)[] | null {
  const gaps = days.map((d) =>
    d.pv1Kwh === null || d.pv2Kwh === null ? null : stringGap(d.pv1Kwh, d.pv2Kwh),
  );
  return gaps.some((g) => g !== null) ? gaps : null;
}

/** Runs of consecutive days the cloud returned no record for, after monitoring started. */
export function missingRuns(
  days: EnergyDayDto[],
  start: IsoDate | null,
): { from: IsoDate; to: IsoDate; days: number }[] {
  const runs: { from: IsoDate; to: IsoDate; days: number }[] = [];
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!d.missing || start === null || d.date < start) continue;
    const last = runs[runs.length - 1];
    if (last && addDays(last.to, 1) === d.date) {
      last.to = d.date;
      last.days += 1;
    } else runs.push({ from: d.date, to: d.date, days: 1 });
  }
  return runs;
}

export function buildEvents(i: EventInput): EventItem[] {
  const ev: EventItem[] = [];
  for (const a of i.alarms) {
    ev.push({
      id: `alarm-${a.id}`,
      at: a.startedAt,
      cat: 'vendor',
      severity: a.severity,
      status:
        a.endedAt !== null && Date.parse(a.endedAt) > Date.parse(a.startedAt)
          ? 'history'
          : a.active && a.endedAt === null && !i.alarmsUncertain
            ? 'active'
            : 'unknown',
      kind: 'alarm',
      alarm: a,
    });
  }
  for (const o of i.outages) {
    ev.push({
      id: `outage-${o.id}`,
      at: o.start,
      cat: 'grid',
      severity: 'warning',
      status: o.end !== null ? 'history' : o.ongoing && i.gridState === 'outage' ? 'active' : 'unknown',
      kind: 'outage',
      outage: o,
    });
    if (ranShort(o, i.reservePct)) {
      ev.push({
        id: `short-${o.id}`,
        at: o.end ?? o.start,
        cat: 'analytics',
        severity: 'fault',
        status: 'history',
        kind: 'short',
        outage: o,
      });
    } else if (isHeavy(o)) {
      ev.push({
        id: `heavy-${o.id}`,
        at: o.start,
        cat: 'analytics',
        severity: 'warning',
        status: 'history',
        kind: 'heavy',
        outage: o,
      });
    }
  }
  for (const g of i.gaps) {
    if (g.minutes < 15) continue;
    ev.push({
      id: `gap-${g.from}`,
      at: g.from,
      cat: 'telemetry',
      severity: 'info',
      status: 'history',
      kind: 'gap',
      minutes: g.minutes,
      from: g.from,
      to: g.to,
    });
  }
  for (const r of missingRuns(i.days, i.monitoringStart)) {
    ev.push({
      id: `missing-${r.from}`,
      at: isoAt(r.to, 23 + 59 / 60),
      cat: 'telemetry',
      severity: 'info',
      status: 'history',
      kind: 'missing',
      ...r,
    });
  }
  if (i.observedAt && i.stringGapPct >= STRING_WARN_PCT) {
    ev.push({
      id: 'strings',
      at: i.observedAt,
      cat: 'analytics',
      severity: 'warning',
      status: 'active',
      kind: 'strings',
      gapPct: i.stringGapPct,
    });
  }
  if (i.exp && !i.tariffConfirmed) {
    ev.push({
      id: 'tariff',
      at: isoAt(i.today, 0),
      cat: 'analytics',
      severity: 'info',
      status: 'active',
      kind: 'tariff',
      price: i.tariff,
    });
  }
  return ev.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// ------------------------------------------------------------------------------ grid voltage, the last 24 hours

export interface VoltagePoint {
  t: IsoDateTime;
  value: number;
}

export interface VoltageChart {
  /** Path in a 1200 × 200 box (200–260 V). */
  path: string;
  /** Bands as a share of the width (0–100). */
  outages: { left: number; width: number; minutes: number }[];
  gaps: { left: number; width: number }[];
  spike: { left: number; volts: number; at: IsoDateTime } | null;
}

export const V_W = 1200;
export const V_H = 200;
const V_MIN = 200;
const V_MAX = plantSite.volts + 30;
/** Readings come every 5 min by day, 15 min at night; a longer silence is missing data. */
const V_BREAK_MS = 40 * 60 * 1000;
export const V_LIMIT = Math.round(plantSite.volts * 1.1);
export const V_NOMINAL = plantSite.volts;
export const voltY = (v: number) =>
  V_H - ((Math.min(V_MAX, Math.max(V_MIN, v)) - V_MIN) / (V_MAX - V_MIN)) * V_H;

export function voltageChart(points: VoltagePoint[], endMs: number, outages: OutageRecord[]): VoltageChart {
  const startMs = endMs - 24 * 3600 * 1000;
  const span = endMs - startMs;
  const X = (ms: number) => ((ms - startMs) / span) * V_W;
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - startMs) / span) * 100));
  const pts = points
    .map((p) => ({ ms: Date.parse(p.t), value: p.value, t: p.t }))
    .filter((p) => p.ms >= startMs && p.ms <= endMs)
    .sort((a, b) => a.ms - b.ms);

  const out = outages
    .map((o) => ({ a: Date.parse(o.start), b: o.end ? Date.parse(o.end) : endMs }))
    .filter((o) => o.b > startMs && o.a < endMs);
  /** An outage overlapping [from, to] explains why there are no readings there. */
  const explained = (from: number, to: number) => out.some((o) => o.a < to && o.b > from);

  let path = '';
  let pen = false;
  let prev = 0;
  const gaps: VoltageChart['gaps'] = [];
  let spike: VoltageChart['spike'] = null;
  for (const p of pts) {
    if (pen && p.ms - prev > V_BREAK_MS) {
      pen = false;
      if (!explained(prev, p.ms)) {
        gaps.push({ left: pct(prev), width: pct(p.ms) - pct(prev) });
      }
    }
    path += `${pen ? ' L ' : ' M '}${X(p.ms).toFixed(1)} ${voltY(p.value).toFixed(1)}`;
    pen = true;
    prev = p.ms;
    if (p.value > V_LIMIT && (!spike || p.value > spike.volts))
      spike = { left: pct(p.ms), volts: p.value, at: p.t };
  }
  // nothing recorded before the first reading / since the last one (unless the grid was down then)
  const first = pts[0];
  const latest = pts[pts.length - 1];
  if (first && first.ms - startMs > V_BREAK_MS && !explained(startMs, first.ms)) {
    gaps.unshift({ left: 0, width: pct(first.ms) });
  }
  if (latest && endMs - latest.ms > V_BREAK_MS && !explained(latest.ms, endMs)) {
    gaps.push({ left: pct(latest.ms), width: 100 - pct(latest.ms) });
  }
  return {
    path: path.trim(),
    outages: out.map((o) => ({
      left: pct(o.a),
      width: pct(o.b) - pct(o.a),
      minutes: Math.round((Math.min(o.b, endMs) - Math.max(o.a, startMs)) / 60000),
    })),
    gaps,
    spike,
  };
}
