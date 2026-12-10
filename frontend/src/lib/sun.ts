import type { IsoDate } from '@/api/types';

// Sunrise / sunset and the clear-sky production curve, computed in the browser: the API gives no sun times.
// City-center coordinates for the Isfahan reference scenario.
const LAT = 32.65;
const LON = 51.67;
const TZ_OFFSET_MIN = 210; // Asia/Tehran, no daylight saving since 2022

const rad = (d: number) => (d * Math.PI) / 180;

export interface SunTimes {
  /** Local hours (0–24, fractional). */
  sunrise: number;
  sunset: number;
}

/** NOAA's low-precision solar position: accurate to a couple of minutes, which is plenty for a chart. */
export function sunTimes(date: IsoDate): SunTimes {
  const d = new Date(`${date}T12:00:00Z`);
  const dayOfYear = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
  const g = (2 * Math.PI * (dayOfYear - 1)) / 365;
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const cosHa =
    Math.cos(rad(90.833)) / (Math.cos(rad(LAT)) * Math.cos(decl)) - Math.tan(rad(LAT)) * Math.tan(decl);
  const ha = (Math.acos(Math.min(1, Math.max(-1, cosHa))) * 180) / Math.PI;
  const rise = 720 - 4 * (LON + ha) - eqTime + TZ_OFFSET_MIN;
  const set = 720 - 4 * (LON - ha) - eqTime + TZ_OFFSET_MIN;
  return { sunrise: rise / 60, sunset: set / 60 };
}

export interface ClearSky {
  /** kW at local hour h under a clear sky (0 at night). */
  at(h: number): number;
  /** The same curve without clipping — where the sun marker sits. */
  sunAt(h: number): number;
}

/**
 * The clear-sky model of the prototype (sim.js): a skewed bell between sunrise and sunset.
 * The export plant's inverter clips at ~92 % of the array's kWp; the self-consumption demo uses a rounder bell.
 */
export function clearSky(kwp: number, sun: SunTimes, profile: 'export-sale' | 'self-consumption'): ClearSky {
  const exp = profile === 'export-sale';
  const peak = kwp * (exp ? 0.924 : 0.755);
  const clip = exp ? kwp * 0.92 : Infinity;
  const power = exp ? 0.78 : 1.25;
  const shape = (h: number) =>
    h > sun.sunrise && h < sun.sunset
      ? peak * Math.pow(Math.sin((Math.PI * (h - sun.sunrise)) / (sun.sunset - sun.sunrise)), power)
      : 0;
  return { at: (h) => Math.min(clip, shape(h)), sunAt: shape };
}

/** The same 5-minute model window for the Live and History comparisons. */
export function clearSkyEnergyUntil(curve: ClearSky, hour: number): number {
  const end = Math.min(288, Math.max(0, hour * 12));
  let energy = 0;
  for (let i = 0; i < end; i++) energy += (curve.at((i + 0.5) / 12) * Math.min(1, end - i)) / 12;
  return energy;
}

export function clearSkyDayKwh(
  date: IsoDate,
  kwp: number,
  profile: 'export-sale' | 'self-consumption',
  until = 24,
): number {
  return clearSkyEnergyUntil(clearSky(kwp, sunTimes(date), profile), until);
}
