/** A larger interval separates telemetry runs. */
export const MAX_STEP_H = 20 / 60;

/** The newest sample at or before the cursor. Samples must be sorted by local hour. */
export function sampleIndexAt(samples: readonly { h: number }[], hour: number): number {
  let low = 0;
  let high = samples.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (samples[middle]!.h <= hour + 1e-9) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export function inTelemetryGap(gaps: readonly (readonly [number, number])[], hour: number): boolean {
  return gaps.some(([start, end]) => hour >= start && hour < end);
}
