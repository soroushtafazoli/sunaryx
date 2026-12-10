import { mockFrames, mockToday } from '@/api/mock/today';
import { isoAt } from '@/lib/dates';
import { dayTelemetry, selectTelemetry, telemetryValues } from './dayTelemetry';

const now = new Date('2026-11-18T08:00:00Z');
const date = '2026-11-17';
const historical = mockFrames(date, now);

describe('day telemetry selection', () => {
  it('uses the requested day and snaps to the nearest sample without interpolating', () => {
    const timeline = dayTelemetry(historical, date, 24);
    const requested = 12 + 4 / 60;
    expect(timeline.samples).toHaveLength(288);
    expect(selectTelemetry(timeline, requested)).toMatchObject({
      hour: 12 + 5 / 60,
      sample: { frame: { t: isoAt(date, 12 + 5 / 60) } },
    });
    expect(dayTelemetry(historical, '2026-11-16', 24).samples).toHaveLength(0);
  });

  it('preserves explicit and inferred gaps and the genuine samples on either side', () => {
    const today = mockToday(now);
    const timeline = dayTelemetry(today, today.date, 11.5);
    expect(selectTelemetry(timeline, 9.5)).toEqual({ hour: 9.5, sample: null });
    expect(selectTelemetry(timeline, 10).sample?.h).toBe(10);
    const cut = dayTelemetry(
      {
        ...historical,
        frames: historical.frames.filter((frame) => frame.t < isoAt(date, 10) || frame.t >= isoAt(date, 11)),
      },
      date,
      24,
    );
    expect(selectTelemetry(cut, 10.9).sample).toBeNull();
    expect(selectTelemetry(cut, 11).sample?.h).toBe(11);
  });

  it('uses the last available observation and preserves a reported trailing gap', () => {
    const bounded = dayTelemetry(historical, date, 10.07);
    expect(bounded.maxHour).toBe(10);
    expect(selectTelemetry(bounded, 10.01).sample).toBeNull();
    const trailing = dayTelemetry(
      {
        ...historical,
        gaps: [{ from: isoAt(date, 9 + 1 / 12), to: isoAt(date, 9.5), minutes: 25 }],
        frames: historical.frames.filter((frame) => frame.t <= isoAt(date, 9)),
      },
      date,
      9.5,
    );
    expect(trailing.maxHour).toBe(9.5);
    expect(selectTelemetry(trailing, 9.5).sample).toBeNull();
  });

  it('keeps zero, ambiguous legacy zero, outage-only load, and signed power distinct', () => {
    const frame = {
      ...historical.frames[0]!,
      pvW: 0,
      gridW: -230,
      batteryW: -550,
      socPct: 0,
      loadW: 600,
      gridState: 'importing' as const,
    };
    expect(telemetryValues(frame, false)).toMatchObject({
      solar: 0,
      export: 0,
      import: 0.23,
      battery: -0.55,
      soc: 0,
      backup: null,
    });
    expect(telemetryValues(frame, true).solar).toBeNull();
    expect(telemetryValues({ ...frame, gridState: 'outage', gridW: 0 }, false).backup).toBe(0.6);
    expect(telemetryValues({ ...frame, gridState: 'unknown' }, false).export).toBeNull();
    expect(telemetryValues(undefined, false)).toMatchObject({
      solar: null,
      export: null,
      soc: null,
      grid: 'unknown',
    });
  });
});
