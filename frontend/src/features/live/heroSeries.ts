import { cloudTransmission } from '@/lib/demoIrradiance';
import { MAX_STEP_H, pointAt } from './model';
import type { DayModel, Now, Pt } from './model';

export const HERO_SERIES = ['production', 'continuation', 'clear', 'export', 'battery', 'backup'] as const;
export type HeroSeries = (typeof HERO_SERIES)[number];
export type HistoricalSeries = Exclude<HeroSeries, 'continuation' | 'clear'>;

export function historicalPower(series: HistoricalSeries, point: Pt, trustedZeros: boolean): number | null {
  switch (series) {
    case 'production':
      return trustedZeros || point.pv !== 0 || (point.pv1 !== null && point.pv2 !== null) ? point.pv : null;
    case 'export':
      // Private transport can substitute zero for an absent power field.
      return point.gridKnown && (trustedZeros || point.grid !== 0) ? Math.max(0, point.grid) : null;
    case 'battery':
      return trustedZeros || point.batt !== 0 ? point.batt : null;
    case 'backup':
      return point.outage && (trustedZeros || point.load > 0) ? point.load : null;
  }
}

export function chartReading(model: DayModel, hour: number, asOf: number): Pt | null {
  if (hour > asOf || model.gaps.some(([from, to]) => hour >= from && hour < to)) return null;
  const point = pointAt(model, hour);
  return point && hour - point.h <= MAX_STEP_H ? point : null;
}

export function continuation(model: DayModel, now: Now, weather: 'clear' | 'cloudy' | null, hour: number) {
  const transmission =
    weather === 'cloudy'
      ? 0.965 * cloudTransmission(hour, true)
      : weather === 'clear'
        ? 0.965
        : now.eClear > 0.3
          ? Math.min(1.05, Math.max(0.3, now.ePv / now.eClear))
          : 0.9;
  return model.clear.at(hour) * transmission;
}

export function historicalPath(
  model: DayModel,
  points: readonly Pt[],
  series: HistoricalSeries,
  trustedZeros: boolean,
  x: (h: number) => string,
  y: (kw: number) => string,
) {
  const runs: string[][] = [];
  let run: string[] = [];
  let previous: Pt | undefined;
  for (const point of points) {
    const power = historicalPower(series, point, trustedZeros);
    const daylight = point.h >= model.SR - 0.09 && point.h <= model.SS + 0.09;
    const gap =
      previous &&
      (point.h - previous.h > MAX_STEP_H ||
        model.gaps.some(([from, to]) => previous!.h < to && point.h >= from));
    if (gap || power === null || (series === 'production' && !daylight)) run = [];
    if (power !== null && (series !== 'production' || daylight)) {
      if (!run.length) runs.push(run);
      run.push(`${x(point.h)} ${y(power)}`);
    }
    previous = point;
  }
  return runs;
}
