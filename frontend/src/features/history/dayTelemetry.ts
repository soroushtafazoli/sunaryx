import type { FrameDto, IsoDate, TodayResponse } from '@/api/types';
import { hourOfDay, isoAt } from '@/lib/dates';
import { inTelemetryGap, MAX_STEP_H, sampleIndexAt } from '@/lib/timeline';

export function dayTelemetry(response: TodayResponse | undefined, date: IsoDate, observedUntil: number) {
  const midnight = Date.parse(isoAt(date, 0));
  const localHour = (time: string) => (Date.parse(time) - midnight) / 3_600_000;
  const samples =
    response?.date === date
      ? response.frames
          .flatMap((frame) => {
            const h = hourOfDay(frame.t);
            return frame.t.slice(0, 10) === date && h >= 0 && h <= observedUntil ? [{ h, frame }] : [];
          })
          .sort((a, b) => a.h - b.h)
      : [];
  const explicit: [number, number][] =
    response?.date === date
      ? response.gaps
          .map(({ from, to }): [number, number] => [
            Math.max(0, localHour(from)),
            Math.min(observedUntil, localHour(to)),
          ])
          .filter(([start, end]) => end > start)
      : [];
  const observedEnd = samples.at(-1)?.h ?? 0;
  const gaps: [number, number][] = [...explicit];
  if (samples[0] && samples[0].h > 0) gaps.push([0, samples[0].h]);
  samples.forEach(({ h }, index) => {
    const previous = samples[index - 1];
    if (
      previous &&
      h - previous.h > MAX_STEP_H + 1e-9 &&
      !explicit.some(([start, end]) => start < h && end > previous.h)
    )
      gaps.push([previous.h + 1e-8, h]);
  });
  if (samples.length && observedUntil < 24 && observedEnd < observedUntil) {
    // Keep an explicitly reported trailing gap; the clock alone is no evidence of observations.
    const throughGap = Math.max(
      observedEnd,
      ...explicit.filter(([start]) => start <= observedEnd + MAX_STEP_H).map(([, end]) => end),
    );
    return { samples, gaps, maxHour: throughGap };
  }
  return { samples, gaps, maxHour: observedEnd };
}

export type DayTelemetry = ReturnType<typeof dayTelemetry>;

export function selectTelemetry(timeline: DayTelemetry, hour: number) {
  const { samples, gaps, maxHour } = timeline;
  const i = sampleIndexAt(samples, hour);
  const previous = samples[i];
  const next = samples[i + 1];
  const exact = previous && Math.abs(hour - previous.h) < 1e-9;
  const between = (from: number, to: number) => gaps.some(([start, end]) => from < end && to > start);
  if (
    hour < 0 ||
    hour > maxHour ||
    !previous ||
    (!exact &&
      (!next || inTelemetryGap(gaps, hour) || hour - previous.h > MAX_STEP_H || between(previous.h, hour)))
  ) {
    return { hour, sample: null };
  }
  const sample =
    next && next.h - hour < hour - previous.h && !inTelemetryGap(gaps, next.h) && !between(hour, next.h)
      ? next
      : previous;
  return { hour: sample.h, sample };
}

export function telemetryValues(frame: FrameDto | undefined, ambiguous: boolean) {
  const power = (value: number | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && (!ambiguous || value !== 0) ? value / 1000 : null;
  const grid = frame?.gridState !== 'unknown' ? power(frame?.gridW) : null;
  return {
    solar: power(frame?.pvW),
    export: grid === null ? null : Math.max(0, grid),
    import: grid !== null && grid < 0 ? -grid : null,
    battery: power(frame?.batteryW),
    soc: frame?.socPct != null && Number.isFinite(frame.socPct) ? frame.socPct : null,
    backup: frame?.gridState === 'outage' ? power(frame.loadW) : null,
    grid: frame?.gridState ?? 'unknown',
  };
}
