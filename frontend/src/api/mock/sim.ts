import { DEMO_BACKUP_LIMIT_KW, DISCHARGE_EFFICIENCY } from '@/lib/batteryRuntime';
import { cloudTransmission } from '@/lib/demoIrradiance';
import { clearSky, sunTimes } from '@/lib/sun';
import type { PlantProfile } from '../types';

// The client-side simulator used only for synthetic fixtures, based on a port of design/zenith-fa/sim.js.
// One day of 5-minute points, kW / kWh, battery + = charging, grid + = exporting.

export const STEP = 1 / 12;
const N = 288;
const CHARGE_EFFICIENCY = 0.95;
const bump = (x: number, a: number, b: number, s = 0.18) =>
  1 / (1 + Math.exp(-(x - a) / s)) / (1 + Math.exp((x - b) / s));

export interface SimPoint {
  h: number;
  pv: number;
  load: number;
  /** + charging / − discharging, kW. */
  batt: number;
  /** + exporting / − importing, kW. */
  grid: number;
  /** 0–1 */
  soc: number;
  gap: boolean;
  outage: boolean;
  pv1: number;
  pv2: number;
  /** Counters at the start of the point (kWh). */
  eExp: number;
  eImp: number;
  ePv: number;
  eChg: number;
  eDis: number;
  eLoad: number;
  ePv1: number;
  ePv2: number;
  eOutSolar: number;
  eOutBatt: number;
}

export interface SimDay {
  profile: PlantProfile;
  SR: number;
  SS: number;
  CAP: number;
  KWP: number;
  RES: number;
  pts: SimPoint[];
  outage: { s: number; e: number } | null;
  gaps: [number, number][];
}

export interface SimOptions {
  /** Local date (for sunrise/sunset). */
  date: string;
  weatherFactor?: number;
  clouds?: boolean;
  gap?: [number, number];
  initialSoc?: number;
  /** Scheduled outage of the export plant (hours), or null for a day without one. */
  outage: { s: number; e: number } | null;
}

function selfConsumption(o: SimOptions): SimDay {
  const { sunrise: SR, sunset: SS } = sunTimes(o.date);
  const CAP = 10.24;
  const KWP = 5.5;
  const MIN = 0.2;
  const PMAX = 2.5;
  const PEAK = 4.15;
  const clearAt = (h: number) =>
    h > SR && h < SS ? PEAK * Math.pow(Math.sin((Math.PI * (h - SR)) / (SS - SR)), 1.25) : 0;
  let soc = o.initialSoc ?? 0.31;
  const pts: SimPoint[] = [];
  const e = { pv: 0, load: 0, imp: 0, exp: 0, chg: 0, dis: 0 };
  for (let i = 0; i <= N; i++) {
    const h = i * STEP;
    const clear = clearAt(h);
    let k = 1 - 0.38 * Math.exp(-(((h - 14.6) / 0.28) ** 2)) - 0.14 * Math.exp(-(((h - 10.2) / 0.15) ** 2));
    k *= 0.955 + 0.02 * Math.sin(h * 9.1);
    const pv = clear * k * (o.weatherFactor ?? 1);
    const load =
      0.34 +
      0.05 * Math.sin(h * 5.3) +
      0.04 * Math.sin(h * 17.7 + 1) +
      0.85 * bump(h, 6.9, 8.4) +
      1.25 * bump(h, 12.1, 13.9) +
      1.5 * bump(h, 18.0, 22.4) +
      0.6 * bump(h, 19.5, 20.3);
    const net = pv - load;
    let batt: number;
    let grid: number;
    if (net > 0) {
      batt = Math.min(net, PMAX, ((1 - soc) * CAP) / (STEP * CHARGE_EFFICIENCY));
      grid = net - batt;
    } else {
      batt = -Math.min(-net, PMAX, Math.max(0, ((soc - MIN) * CAP * DISCHARGE_EFFICIENCY) / STEP));
      grid = net - batt;
    }
    pts.push({
      h,
      pv,
      load,
      batt,
      grid,
      soc,
      gap: false,
      outage: false,
      pv1: pv / 2,
      pv2: pv / 2,
      eExp: e.exp,
      eImp: e.imp,
      ePv: e.pv,
      eChg: e.chg,
      eDis: e.dis,
      eLoad: e.load,
      ePv1: e.pv / 2,
      ePv2: e.pv / 2,
      eOutSolar: 0,
      eOutBatt: 0,
    });
    soc += ((batt >= 0 ? batt * CHARGE_EFFICIENCY : batt / DISCHARGE_EFFICIENCY) * STEP) / CAP;
    e.pv += pv * STEP;
    e.load += load * STEP;
    if (grid > 0) e.exp += grid * STEP;
    else e.imp -= grid * STEP;
    if (batt > 0) e.chg += batt * STEP;
    else e.dis -= batt * STEP;
  }
  return { profile: 'self-consumption', SR, SS, CAP, KWP, RES: MIN, pts, outage: null, gaps: [] };
}

/** Export plant with AC-equivalent flows and charge/discharge losses at the battery boundary. */
function exportSale(o: SimOptions): SimDay {
  const { sunrise: SR, sunset: SS } = sunTimes(o.date);
  const CAP = 5.12;
  const KWP = 5;
  const RES = 0.2;
  const CHG = 1.0;
  const STANDBY = 0.006;
  const outage = o.outage;
  const clearAt = clearSky(KWP, { sunrise: SR, sunset: SS }, 'export-sale').at;
  const houseLoad = (h: number) => {
    let l = 0.82 + 0.1 * Math.sin(h * 4.1) + 0.05 * Math.sin(h * 13.3 + 2) + 0.35 * bump(h, 17.3, 21.5);
    if (outage) l += 2.7 * bump(h, outage.s + 0.8, outage.s + 1.45, 0.05); // a heater is switched on mid-outage
    return l;
  };
  let soc = o.initialSoc ?? 0.54;
  const pts: SimPoint[] = [];
  const e = { pv: 0, load: 0, imp: 0, exp: 0, chg: 0, dis: 0, pv1: 0, pv2: 0, oSolar: 0, oBatt: 0 };
  for (let i = 0; i <= N; i++) {
    const h = i * STEP;
    const clear = clearAt(h);
    let k = 1 - 0.1 * Math.exp(-(((h - 10.6) / 0.35) ** 2)) - 0.22 * Math.exp(-(((h - 14.2) / 0.18) ** 2));
    k *= 0.965 + 0.015 * Math.sin(h * 8.3);
    if (o.clouds) k *= cloudTransmission(h);
    const pvAvail = clear * k * (o.weatherFactor ?? 1);
    const down = !!outage && h >= outage.s && h < outage.e;
    let pv = pvAvail;
    let load: number;
    let batt: number;
    let grid = 0;
    if (down) {
      load = houseLoad(h);
      const sh = Math.min(pvAvail, load);
      const room = Math.max(0, ((1 - soc) * CAP) / (STEP * CHARGE_EFFICIENCY));
      const sb = Math.min(pvAvail - sh, CHG, room);
      pv = sh + sb;
      const need = load - sh;
      const bh = Math.min(
        need,
        DEMO_BACKUP_LIMIT_KW,
        Math.max(0, ((soc - RES) * CAP * DISCHARGE_EFFICIENCY) / STEP),
      );
      batt = sb - bh;
      load = sh + bh;
    } else {
      load = STANDBY;
      const sh = Math.min(pv, load);
      const sb = Math.max(0, Math.min(pv - sh, CHG, ((1 - soc) * CAP) / (STEP * CHARGE_EFFICIENCY)));
      const sg = Math.max(0, pv - sh - sb);
      batt = sb;
      grid = sg - (load - sh);
    }
    const sk = Math.max(0, pv);
    const d = h < 10 ? 0.07 * (1 - Math.max(0, (h - 8.5) / 1.5)) + 0.015 : 0.015;
    const pv1 = sk / (2 - d);
    const pv2 = sk - pv1;
    const gap = !!o.gap && h >= o.gap[0] && h < o.gap[1];
    pts.push({
      h,
      pv,
      load,
      batt,
      grid,
      soc,
      gap,
      outage: down,
      pv1,
      pv2,
      eExp: e.exp,
      eImp: e.imp,
      ePv: e.pv,
      eChg: e.chg,
      eDis: e.dis,
      eLoad: e.load,
      ePv1: e.pv1,
      ePv2: e.pv2,
      eOutSolar: e.oSolar,
      eOutBatt: e.oBatt,
    });
    if (down) {
      e.oSolar += (load - Math.max(0, -batt)) * STEP;
      e.oBatt += Math.max(0, -batt) * STEP;
    }
    const stored = batt >= 0 ? batt * CHARGE_EFFICIENCY : batt / DISCHARGE_EFFICIENCY;
    soc = Math.min(1, Math.max(RES, soc + (stored * STEP) / CAP));
    e.pv += pv * STEP;
    e.pv1 += pv1 * STEP;
    e.pv2 += pv2 * STEP;
    e.load += load * STEP;
    if (grid > 0) e.exp += grid * STEP;
    else e.imp -= grid * STEP;
    if (batt > 0) e.chg += batt * STEP;
    else e.dis -= batt * STEP;
  }
  return { profile: 'export-sale', SR, SS, CAP, KWP, RES, pts, outage, gaps: o.gap ? [o.gap] : [] };
}

export function simulateDay(profile: PlantProfile, o: SimOptions): SimDay {
  return profile === 'export-sale' ? exportSale(o) : selfConsumption(o);
}
