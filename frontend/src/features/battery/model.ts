import type { FrameDto, GapDto, IsoDate, OutageRecord } from '@/api/types';
import { batteryRuntime } from '@/lib/batteryRuntime';
import { addDays, diffDays, hourOfDay } from '@/lib/dates';
import { scheduledHours } from '@/lib/outageSchedule';
import type { OutageWindow } from '@/lib/outageSchedule';

// The battery page's arithmetic: will the battery cover the next outage, and what did the last week look like.
// Pure functions (state of charge 0–1, power in kW, energy in kWh, time in local hours).

export interface CoverageInput {
  /** State of charge 0–1, or null until reported. */
  soc: number | null;
  capacityKwh: number | null;
  /** Reserve 0–1: below it the battery is kept for outages. */
  reserve: number | null;
  /** Whole-house draw assumed during an outage (kW). */
  typicalKw: number | null;
  /** Daily outage from the settings. */
  sched: OutageWindow | null;
  hourNow: number;
  maxOutputKw: number | null;
  /** Highest load seen in recent outages (kW) — the "heavy appliance" case. */
  peakKw: number;
}

type Schedule = { when: 'today' | 'tomorrow'; sched: OutageWindow };
export type Coverage =
  | { kind: 'off' }
  | ({ kind: 'unknown'; need: number | null; have: number | null } & Schedule)
  | ({ kind: 'limited'; need: number | null; have: number | null } & Schedule)
  | ({
      kind: 'ok' | 'short';
      need: number;
      have: number;
      spareHours: number;
      shortHours: number;
      heavyKw: number | null;
      heavyNeed: number;
      heavyHours: number;
      heavyExceedsLimit: boolean;
    } & Schedule);

/** Checks the planned duration against today's charge, with no projected charging. */
export function coverage(i: CoverageInput): Coverage {
  const hours = scheduledHours(i.sched);
  if (!i.sched || hours === null) return { kind: 'off' };
  const time: Schedule = { when: i.hourNow < i.sched.s ? 'today' : 'tomorrow', sched: i.sched };
  const battery = { soc: i.soc, reserve: i.reserve, capacityKwh: i.capacityKwh, maxOutputKw: i.maxOutputKw };
  const run = batteryRuntime({ ...battery, loadKw: i.typicalKw });
  const need = i.typicalKw === null ? null : hours * i.typicalKw;
  const have = run.availableKwh;
  if (run.exceedsLimit) return { kind: 'limited', ...time, need, have };
  if (run.hours === null || run.availableKwh === null || i.typicalKw === null)
    return { kind: 'unknown', ...time, need, have };
  const heavyKw = i.peakKw > i.typicalKw + 0.3 ? i.peakKw : null;
  const heavy = batteryRuntime({ ...battery, loadKw: heavyKw });
  return {
    ...time,
    kind: run.hours >= hours ? 'ok' : 'short',
    need: hours * i.typicalKw,
    have: run.availableKwh,
    spareHours: Math.max(0, run.hours - hours),
    shortHours: Math.max(0, hours - run.hours),
    heavyKw,
    heavyNeed: heavyKw ? hours * heavyKw : 0,
    heavyHours: heavy.hours ?? 0,
    heavyExceedsLimit: heavy.exceedsLimit,
  };
}

export function simulationStatus(
  runtime: ReturnType<typeof batteryRuntime>,
  maxOutputKw: number | null,
  scheduledHours: number | null,
) {
  if (runtime.exceedsLimit) return 'Limited';
  if (runtime.hours === null || maxOutputKw === null) return 'Unknown';
  if (runtime.hours === 0 || (scheduledHours !== null && runtime.hours < scheduledHours))
    return 'Insufficient';
  return 'Ready';
}

// ------------------------------------------------------------------------------ the week's charge chart

export interface SocDay {
  date: IsoDate;
  frames: FrameDto[];
  gaps: GapDto[];
}

export interface SocChart {
  /** SVG paths in a 1200 × 220 box. */
  line: string;
  fill: string;
  /** Bands as a share of the width (0–100). */
  outages: { left: number; width: number }[];
  gaps: { left: number; width: number }[];
  /** Lowest charge of each outage, as a share of the box. */
  marks: { left: number; top: number; pct: number }[];
  lowest: { pct: number; date: IsoDate } | null;
  /** The newest sample, as a share of the width. */
  nowLeft: number | null;
}

export const SOC_W = 1200;
export const SOC_H = 220;
/** The backend's gap threshold (20 min): a longer silence between frames is a hole, a 10-minute step is not. */
const BREAK_HOURS = 20 / 60;

/** Charge over `days` (oldest first, `days.length` columns wide). A missing frame is a hole in the line. */
export function socChart(days: SocDay[], outages: OutageRecord[], today: IsoDate): SocChart {
  const n = days.length;
  const X = (abs: number) => (abs / n) * SOC_W;
  const Y = (soc: number) => 200 - (soc / 100) * 184;
  const first = days[0]?.date ?? today;
  const abs = (iso: string) => diffDays(first, iso.slice(0, 10)) + hourOfDay(iso) / 24;

  let line = '';
  let fill = '';
  let lowest: SocChart['lowest'] = null;
  let last: { x: number; abs: number } | null = null;
  for (const d of days) {
    let run: [number, number][] = [];
    let prevH = -1;
    const flush = () => {
      if (run.length > 1) {
        line += `M ${run.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ')} `;
        fill += `M ${run[0]![0].toFixed(1)} 200 L ${run.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ')} L ${run[run.length - 1]![0].toFixed(1)} 200 Z `;
      }
      run = [];
    };
    for (const f of d.frames) {
      const h = hourOfDay(f.t);
      if (f.socPct === null || (prevH >= 0 && h - prevH > BREAK_HOURS)) flush();
      prevH = h;
      if (f.socPct === null) continue;
      const a = abs(f.t);
      run.push([X(a), Y(f.socPct)]);
      last = { x: X(a), abs: a };
      if (!lowest || f.socPct < lowest.pct) lowest = { pct: f.socPct, date: d.date };
    }
    flush();
  }

  const band = (a: number, b: number) => {
    const left = Math.max(0, (a / n) * 100);
    return { left, width: Math.max(0, (Math.min(n, b) / n) * 100 - left) };
  };
  const bands = outages
    .filter((o) => o.start.slice(0, 10) >= first)
    .map((o) => ({ a: abs(o.start), b: o.end ? abs(o.end) : (last?.abs ?? abs(o.start)) }));
  const marks: SocChart['marks'] = [];
  for (const { a, b } of bands) {
    let low: { abs: number; pct: number } | null = null;
    for (const d of days) {
      for (const f of d.frames) {
        const at = abs(f.t);
        if (f.socPct === null || at < a || at > b + 0.5 / 24) continue;
        if (!low || f.socPct < low.pct) low = { abs: at, pct: f.socPct };
      }
    }
    if (low) marks.push({ left: (low.abs / n) * 100, top: (Y(low.pct) / SOC_H) * 100, pct: low.pct });
  }
  const gaps = days.flatMap((d) => d.gaps.map((g) => band(abs(g.from), abs(g.to))));
  return {
    line: line.trim(),
    fill: fill.trim(),
    outages: bands.map(({ a, b }) => band(a, b)),
    gaps,
    marks,
    lowest,
    nowLeft: last ? (last.abs / n) * 100 : null,
  };
}

/** The last `n` plant days ending today, oldest first. */
export const lastDays = (today: IsoDate, n: number): IsoDate[] =>
  Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)));

// ------------------------------------------------------------------------------ outage log

export interface OutageStats {
  count: number;
  totalMinutes: number;
  completedCount: number;
  longestMinutes: number;
  batteryKwh: number;
  solarKwh: number;
  lowest: { pct: number; date: IsoDate } | null;
  short: number;
}

/** A battery that reached its reserve before the grid came back (or is within a point of it). */
export const ranShort = (o: OutageRecord, reservePct: number | null) =>
  reservePct !== null && o.minSocPct !== null && o.minSocPct <= reservePct;

export const isHeavy = (o: OutageRecord) => o.peakLoadW > 2500;

export function outageStats(outages: OutageRecord[], reservePct: number | null): OutageStats {
  const s: OutageStats = {
    count: outages.length,
    totalMinutes: 0,
    completedCount: 0,
    longestMinutes: 0,
    batteryKwh: 0,
    solarKwh: 0,
    lowest: null,
    short: 0,
  };
  for (const o of outages) {
    if (!o.ongoing && o.durationMinutes !== null) {
      s.completedCount += 1;
      s.totalMinutes += o.durationMinutes;
      s.longestMinutes = Math.max(s.longestMinutes, o.durationMinutes);
    }
    s.batteryKwh += o.batteryKwh;
    s.solarKwh += o.solarKwh;
    if (o.minSocPct !== null && (!s.lowest || o.minSocPct < s.lowest.pct))
      s.lowest = { pct: o.minSocPct, date: o.start.slice(0, 10) };
    if (ranShort(o, reservePct)) s.short += 1;
  }
  return s;
}
