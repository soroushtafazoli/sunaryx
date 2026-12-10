import type { FrameDto, GapDto, IsoDate, LiveResponse, PlantProfile } from '@/api/types';
import { hourOfDay } from '@/lib/dates';
import { inTelemetryGap, MAX_STEP_H, sampleIndexAt } from '@/lib/timeline';
import { clearSky, clearSkyEnergyUntil, sunTimes } from '@/lib/sun';
import type { ClearSky } from '@/lib/sun';

// The day model behind the live page: today's frames turned into points on a 24-hour axis, with running energy
// counters, per-link power flows for the Sankey and the outage spans — everything the prototype's sim.js produced,
// but computed from the API's frames. Power is in kW and energy in kWh here (the API speaks W).

export type LinkId = 'solar-grid' | 'solar-battery' | 'solar-home' | 'battery-home' | 'grid-home';
export type Links = Record<LinkId, number>;

export interface Counters {
  ePv: number;
  eClear: number;
  eLoad: number;
  eImp: number;
  eExp: number;
  eChg: number;
  eDis: number;
  ePv1: number | null;
  ePv2: number | null;
  eOutSolar: number;
  eOutBatt: number;
}

export interface Pt extends Counters {
  h: number;
  gridKnown: boolean;
  pv: number;
  pv1: number | null;
  pv2: number | null;
  load: number;
  batt: number;
  grid: number;
  /** 0–1, or null when the inverter did not report it. */
  soc: number | null;
  outage: boolean;
  L: Links;
}

/** The plant at one moment (a frame, a gap, or the live snapshot). */
export interface Now extends Counters {
  /** No data for this moment (logger offline): only the last known counters are shown. */
  gap: boolean;
  gridKnown: boolean;
  outage: boolean;
  pv: number;
  pv1: number | null;
  pv2: number | null;
  load: number;
  batt: number;
  grid: number;
  soc: number | null;
  L: Links;
}

export interface OutageSpan {
  s: number;
  /** null while the grid is still down at the end of the data. */
  e: number | null;
}

export interface DayModel {
  date: IsoDate;
  profile: PlantProfile;
  SR: number;
  SS: number;
  KWP: number;
  /** Battery capacity (kWh) and reserve (0–1). */
  CAP: number | null;
  RES: number | null;
  simulated: boolean;
  pts: Pt[];
  gaps: [number, number][];
  spans: OutageSpan[];
  clear: ClearSky;
  /** Clear-sky energy from midnight to `h` (kWh). */
  clearEnergy(h: number): number;
  /** Hour of the newest frame, or null when there are none yet. */
  lastH: number | null;
}

export interface ModelInput {
  date: IsoDate;
  profile: PlantProfile;
  kwp: number;
  capacityKwh: number | null;
  reservePct: number | null;
  simulated?: boolean;
  frames: FrameDto[];
  gaps: GapDto[];
}

const kw = (w: number) => w / 1000;
export { MAX_STEP_H };
const NO_LINKS: Links = {
  'solar-grid': 0,
  'solar-battery': 0,
  'solar-home': 0,
  'battery-home': 0,
  'grid-home': 0,
};

/** Where a moment's power went: solar to the battery / grid / house, battery and grid to the house. */
export function linksOf(p: { pv: number; load: number; batt: number; grid: number }): Links {
  const pv = Math.max(0, p.pv);
  const chg = Math.max(0, p.batt);
  const dis = Math.max(0, -p.batt);
  const sell = Math.max(0, p.grid);
  const buy = Math.max(0, -p.grid);
  const sb = Math.min(pv, chg);
  const sg = Math.min(pv - sb, sell);
  const measuredLoad = Math.max(0, p.load);
  const sh = Math.min(measuredLoad, pv - sb - sg);
  const bh = Math.min(dis, measuredLoad - sh);
  const gh = Math.min(buy, measuredLoad - sh - bh);
  return {
    'solar-grid': sg,
    'solar-battery': sb,
    'solar-home': sh,
    'battery-home': bh,
    'grid-home': gh,
  };
}

export function buildDayModel(input: ModelInput): DayModel {
  const sun = sunTimes(input.date);
  const clear = clearSky(input.kwp, sun, input.profile);

  const clearEnergy = (h: number) => clearSkyEnergyUntil(clear, h);
  const gaps: [number, number][] = input.gaps.map((g) => [hourOfDay(g.from), hourOfDay(g.to)]);
  const sorted = [...input.frames].sort((a, b) => a.t.localeCompare(b.t));
  const pts: Pt[] = [];
  const e = { pv: 0, load: 0, imp: 0, exp: 0, chg: 0, dis: 0, pv1: 0, pv2: 0, oSolar: 0, oBatt: 0 };
  let hasStrings = false;
  sorted.forEach((f, i) => {
    const h = hourOfDay(f.t);
    const p = {
      pv: kw(f.pvW),
      load: kw(f.loadW),
      batt: kw(f.batteryW),
      grid: kw(f.gridW),
    };
    const L = linksOf(p);
    if (f.pv1W !== null) hasStrings = true;
    pts.push({
      h,
      gridKnown: f.gridState !== 'unknown',
      ...p,
      pv1: f.pv1W === null ? null : kw(f.pv1W),
      pv2: f.pv2W === null ? null : kw(f.pv2W),
      soc: f.socPct === null ? null : f.socPct / 100,
      outage: f.gridState === 'outage',
      L,
      ePv: e.pv,
      eClear: clearEnergy(h),
      eLoad: e.load,
      eImp: e.imp,
      eExp: e.exp,
      eChg: e.chg,
      eDis: e.dis,
      ePv1: null,
      ePv2: null,
      eOutSolar: e.oSolar,
      eOutBatt: e.oBatt,
    });
    pts[pts.length - 1]!.ePv1 = e.pv1;
    pts[pts.length - 1]!.ePv2 = e.pv2;
    const next = sorted[i + 1];
    const nextHour = next ? hourOfDay(next.t) : h;
    const dt = nextHour - h;
    const unobserved = dt > MAX_STEP_H || gaps.some(([a, b]) => h < b && nextHour > a);
    if (dt > 0 && !unobserved) {
      e.pv += p.pv * dt;
      e.load += p.load * dt;
      if (p.grid > 0) e.exp += p.grid * dt;
      else e.imp -= p.grid * dt;
      if (p.batt > 0) e.chg += p.batt * dt;
      else e.dis -= p.batt * dt;
      e.pv1 += (f.pv1W === null ? 0 : kw(f.pv1W)) * dt;
      e.pv2 += (f.pv2W === null ? 0 : kw(f.pv2W)) * dt;
      if (f.gridState === 'outage') {
        e.oSolar += L['solar-home'] * dt;
        e.oBatt += L['battery-home'] * dt;
      }
    }
  });
  if (!hasStrings) {
    for (const p of pts) {
      p.ePv1 = null;
      p.ePv2 = null;
    }
  }

  // contiguous outage frames → spans; the last one stays open while the newest frame is still an outage
  const spans: OutageSpan[] = [];
  pts.forEach((p, i) => {
    const prev = pts[i - 1];
    if (p.outage && !prev?.outage) spans.push({ s: p.h, e: null });
    if (!p.outage && prev?.outage) spans[spans.length - 1]!.e = p.h;
  });

  return {
    date: input.date,
    profile: input.profile,
    SR: sun.sunrise,
    SS: sun.sunset,
    KWP: input.kwp,
    CAP: input.capacityKwh,
    RES: input.reservePct === null ? null : input.reservePct / 100,
    simulated: input.simulated ?? false,
    pts,
    gaps,
    spans,
    clear,
    clearEnergy,
    lastH: pts.length ? pts[pts.length - 1]!.h : null,
  };
}

const ZERO: Counters = {
  ePv: 0,
  eClear: 0,
  eLoad: 0,
  eImp: 0,
  eExp: 0,
  eChg: 0,
  eDis: 0,
  ePv1: null,
  ePv2: null,
  eOutSolar: 0,
  eOutBatt: 0,
};

/** The newest point at or before `hour`. */
export function pointAt(m: DayModel, hour: number): Pt | null {
  return m.pts[sampleIndexAt(m.pts, hour)] ?? null;
}

/** What the plant was doing at `hour` — a frame, or "no data" inside a gap (the last counters stay). */
export function frameAt(m: DayModel, hour: number): Now {
  const p = pointAt(m, hour);
  const inGap = inTelemetryGap(m.gaps, hour) || (!!p && hour - p.h > MAX_STEP_H);
  if (!p)
    return {
      ...ZERO,
      eClear: m.clearEnergy(hour),
      gap: true,
      gridKnown: false,
      outage: false,
      pv: 0,
      pv1: null,
      pv2: null,
      load: 0,
      batt: 0,
      grid: 0,
      soc: null,
      L: NO_LINKS,
    };
  if (inGap) {
    return {
      ...p,
      eClear: m.clearEnergy(hour),
      gap: true,
      gridKnown: false,
      outage: false,
      soc: null,
      pv: 0,
      pv1: null,
      pv2: null,
      load: 0,
      batt: 0,
      grid: 0,
      L: NO_LINKS,
    };
  }
  return { ...p, eClear: m.clearEnergy(hour), gap: false };
}

/** The live snapshot as a moment: power and counters come straight from the inverter's own numbers. */
export function liveNow(m: DayModel, live: LiveResponse, hour: number): Now {
  const base = frameAt(m, hour);
  const p = live.power;
  const power = { pv: kw(p.pvW), load: kw(p.loadW), batt: kw(p.batteryW), grid: kw(p.gridW) };
  const t = live.today;
  return {
    ...base,
    gap: live.isStale,
    gridKnown: !live.isStale && p.gridState !== 'unknown',
    outage: !live.isStale && p.gridState === 'outage',
    ...power,
    pv1: p.pv1W === null ? null : kw(p.pv1W),
    pv2: p.pv2W === null ? null : kw(p.pv2W),
    soc: live.isStale || p.batterySocPct === null ? null : p.batterySocPct / 100,
    L: live.isStale ? NO_LINKS : linksOf(power),
    eClear: m.clearEnergy(live.observedAt.slice(0, 10) === m.date ? hourOfDay(live.observedAt) : hour),
    ePv: t.productionKwh,
    eLoad: t.consumptionKwh,
    eImp: t.importKwh,
    eExp: t.exportKwh,
    eChg: t.chargeKwh,
    eDis: t.dischargeKwh,
    ePv1: t.pv1Kwh,
    ePv2: t.pv2Kwh,
  };
}

export type Sky = 'dawn' | 'day' | 'dusk' | 'night';

/** The sky palette for an hour of the day (the hero follows the sun). */
export function skyAt(hour: number, SR: number, SS: number): Sky {
  if (hour >= SR - 0.75 && hour < SR + 1.25) return 'dawn';
  if (hour >= SR + 1.25 && hour < SS - 1.25) return 'day';
  if (hour >= SS - 1.25 && hour < SS + 0.75) return 'dusk';
  return 'night';
}
