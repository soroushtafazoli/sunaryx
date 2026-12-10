import type { FrameDto, GapDto, IsoDate, OutageRecord, PlantProfile } from '@/api/types';
import { isoAt } from '@/lib/dates';
import { clearSky, sunTimes } from '@/lib/sun';
import { MAX_STEP_H } from '@/lib/timeline';
import type { DayTelemetry } from './dayTelemetry';
import { dayTelemetry, telemetryValues } from './dayTelemetry';
import { outageSpan } from './metrics';

// Geometry of the history page's "power through the day" chart: SVG paths in a 1200 × 240 box, x = hour × 50,
// y = 40 px per kW (0–6 kW) and, for the battery charge, 200 px for 100 %. Missing frames are holes, not lines.

export const DAY_W = 1200;
export const DAY_H = 240;
const X = (h: number) => +(h * 50).toFixed(1);
export const YKW = (kw: number) => +(DAY_H - Math.min(6, Math.max(0, kw)) * 40).toFixed(1);
export const YSOC = (pct: number) => +(DAY_H - (Math.min(100, Math.max(0, pct)) / 100) * 200).toFixed(1);

export interface Band {
  s: number;
  e: number;
}

export interface DayCurve {
  area: string;
  clear: string;
  clearAt(hour: number): number;
  soc: string;
  load: string;
  peak: { kw: number; hour: number } | null;
  outages: Band[];
  gaps: Band[];
  /** The newest frame's hour when the day is still going on. */
  nowHour: number | null;
}

interface Opts {
  date: IsoDate;
  kwp: number;
  profile: PlantProfile;
  outages: OutageRecord[];
  isToday: boolean;
  ambiguous?: boolean;
}

/** Runs of consecutive frames (a run ends where a frame is missing). */
function runs<T extends { h: number }>(
  pts: T[],
  gaps: DayTelemetry['gaps'],
  valid: (point: T) => boolean,
): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const p of pts) {
    const prev = cur[cur.length - 1];
    const available = valid(p);
    if (
      prev &&
      (!available ||
        p.h - prev.h > MAX_STEP_H + 1e-9 ||
        gaps.some(([start, end]) => p.h > start && prev.h < end))
    ) {
      out.push(cur);
      cur = [];
    }
    if (available) cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

export function dayCurve(
  frames: FrameDto[],
  gaps: GapDto[],
  o: Opts,
  timeline = dayTelemetry({ date: o.date, timeZone: 'Asia/Tehran', frames, gaps }, o.date, 24),
): DayCurve {
  const pts = timeline.samples.map(({ h, frame }) => ({ h, ...telemetryValues(frame, !!o.ambiguous) }));
  const clearCurve = clearSky(o.kwp, sunTimes(o.date), o.profile);

  let area = '';
  let soc = '';
  let load = '';
  let peak: DayCurve['peak'] = null;
  for (const run of runs(pts, timeline.gaps, (p) => p.solar !== null)) {
    if (run.length > 1) {
      area += `M ${X(run[0]!.h)} ${DAY_H} ${run.map((p) => `L ${X(p.h)} ${YKW(p.solar!)}`).join(' ')} L ${X(run[run.length - 1]!.h)} ${DAY_H} Z `;
    }
    for (const p of run) if (!peak || p.solar! > peak.kw) peak = { kw: p.solar!, hour: p.h };
  }
  for (const run of runs(pts, timeline.gaps, (p) => p.soc !== null)) {
    if (run.length > 1) soc += `M ${run.map((p) => `${X(p.h)} ${YSOC(p.soc!)}`).join(' L ')} `;
  }
  for (const run of runs(pts, timeline.gaps, (p) => p.backup !== null)) {
    if (run.length > 1) load += `M ${run.map((p) => `${X(p.h)} ${YKW(p.backup!)}`).join(' L ')} `;
  }

  // the clear-sky curve, from first light to last light
  let clear = '';
  for (let i = 0; i <= 288; i++) {
    const h = i / 12;
    const kw = clearCurve.at(h);
    if (kw > 0) clear += `${clear ? ' L ' : 'M '}${X(h)} ${YKW(kw)}`;
  }

  const lastHour = pts.length ? timeline.maxHour : null;
  const observedAt = o.isToday && lastHour !== null ? Date.parse(isoAt(o.date, lastHour)) : Infinity;
  const outages = o.outages.map((r) => outageSpan(o.date, r, observedAt)).filter((span) => span !== null);
  const gapBands: Band[] = timeline.gaps.map(([s, e]) => ({ s, e }));
  return {
    area: area.trim(),
    clear,
    clearAt: (hour) => clearCurve.at(hour),
    soc: soc.trim(),
    load: load.trim(),
    peak: peak && peak.kw > 0.05 ? peak : null,
    outages,
    gaps: gapBands,
    nowHour: o.isToday ? lastHour : null,
  };
}

/** x of an hour in the chart's 0–100 % horizontal scale. */
export const pctX = (h: number) => (h / 24) * 100;
