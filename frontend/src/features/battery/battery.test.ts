import { mockFrames } from '@/api/mock/today';
import type { OutageRecord } from '@/api/types';
import { batteryRuntime } from '@/lib/batteryRuntime';
import { addDays } from '@/lib/dates';
import { scheduledHours, scheduledWindow } from '@/lib/outageSchedule';
import { coverage, lastDays, outageStats, ranShort, simulationStatus, socChart } from './model';
import type { CoverageInput } from './model';

const TODAY = '2026-11-18';
const NOW = new Date('2026-11-18T08:00:00Z');

const base: CoverageInput = {
  soc: 1,
  capacityKwh: 5.12,
  reserve: 0.2,
  typicalKw: 1.1,
  sched: { s: 16.5, e: 18.5 },
  hourNow: 11.5,
  maxOutputKw: 3,
  peakKw: 0,
};

describe('coverage of the next outage', () => {
  it('is off without a schedule', () => {
    expect(coverage({ ...base, sched: null })).toEqual({ kind: 'off' });
  });

  it('is enough when the battery will be full and the outage is two hours at a typical load', () => {
    const c = coverage(base);
    expect(c).toMatchObject({ kind: 'ok', when: 'today' });
    if (c.kind !== 'ok') throw new Error('unexpected');
    expect(c.need).toBeCloseTo(2.2);
    expect(c.have).toBeCloseTo(3.6864);
    expect(c.spareHours).toBeGreaterThan(1);
  });

  it('falls short with a heavier load, and says by how much', () => {
    const c = coverage({ ...base, typicalKw: 2.6 });
    expect(c.kind).toBe('short');
    if (c.kind !== 'short') throw new Error('unexpected');
    expect(c.shortHours).toBeGreaterThan(0);
  });

  it('does not predict solar charging, and leaves unknown SoC unknown', () => {
    const low = coverage({ ...base, soc: 0.5 });
    expect(low.kind).toBe('short');
    if (low.kind === 'short') expect(low.have).toBeCloseTo(1.3824);
    expect(coverage({ ...base, soc: null })).toMatchObject({ kind: 'unknown' });
  });

  it('refers to tomorrow once today’s outage has started', () => {
    const c = coverage({ ...base, hourNow: 17 });
    if (c.kind === 'off') throw new Error('unexpected');
    expect(c.when).toBe('tomorrow');
  });

  it('uses the entire 22:30 to next day 01:30 schedule for both readiness and simulation', () => {
    const sched = scheduledWindow({ enabled: true, startHour: 22.5, durationHours: 3 });
    const hours = scheduledHours(sched);
    expect(sched).toEqual({ s: 22.5, e: 25.5 });
    expect(hours).toBe(3);
    const result = coverage({ ...base, typicalKw: 1.75, sched });
    expect(result).toMatchObject({ kind: 'short', when: 'today', need: 5.25 });
    expect(coverage({ ...base, hourNow: 22.5, sched })).toMatchObject({ when: 'tomorrow' });
    const run = batteryRuntime({ ...base, loadKw: 1.75 });
    expect(simulationStatus(run, base.maxOutputKw, hours)).toBe('Insufficient');
  });

  it('adds the heavy-appliance case when recent outages peaked far above the typical load', () => {
    const c = coverage({ ...base, peakKw: 2.9 });
    if (c.kind !== 'ok') throw new Error('unexpected');
    expect(c.heavyKw).toBe(2.9);
    expect(c.heavyNeed).toBeCloseTo(5.8);
    expect(c.heavyHours).toBeCloseTo(c.have / 2.9);
    expect(coverage({ ...base, peakKw: 1.2 })).toMatchObject({ heavyKw: null });
  });

  it('uses deliverable energy, handles reserve and checks output power', () => {
    const input = { soc: 1, reserve: 0.2, capacityKwh: 5, loadKw: 1, maxOutputKw: 3 };
    expect(batteryRuntime(input).hours).toBeCloseTo(3.6);
    expect(batteryRuntime({ ...input, soc: 0.1 }).hours).toBe(0);
    expect(batteryRuntime({ ...input, soc: null }).hours).toBeNull();
    expect(batteryRuntime({ ...input, loadKw: 0 }).hours).toBeNull();
    expect(batteryRuntime({ ...input, loadKw: 3.1 })).toMatchObject({ hours: null, exceedsLimit: true });
    expect(coverage({ ...base, typicalKw: 3.2 })).toMatchObject({ kind: 'limited' });
  });

  it('distinguishes an energy shortfall, an unsupported load and unavailable inputs', () => {
    const input = { soc: 0.6, reserve: 0.3, capacityKwh: 10, loadKw: 1.35, maxOutputKw: 3 };
    const run = batteryRuntime(input);
    expect(run.availableKwh).toBeCloseTo(2.7);
    expect(simulationStatus(run, 3, 2)).toBe('Ready');
    expect(simulationStatus(run, 3, 3)).toBe('Insufficient');
    expect(simulationStatus(run, null, null)).toBe('Unknown');
    expect(simulationStatus(batteryRuntime({ ...input, soc: null }), 3, 2)).toBe('Unknown');
    expect(simulationStatus(batteryRuntime({ ...input, loadKw: 3.2 }), 3, 2)).toBe('Limited');
  });
});

const outage = (over: Partial<OutageRecord>): OutageRecord => ({
  id: 1,
  start: '2026-11-16T16:30:00+03:30',
  end: '2026-11-16T18:30:00+03:30',
  ongoing: false,
  durationMinutes: 120,
  batteryKwh: 2,
  solarKwh: 0.1,
  energyUsedKwh: 2.1,
  minSocPct: 55,
  peakLoadW: 1500,
  averageLoadW: 1050,
  ...over,
});

describe('outage statistics', () => {
  it('flags an outage that went down to the reserve', () => {
    expect(ranShort(outage({ minSocPct: 20 }), 20)).toBe(true);
    expect(ranShort(outage({ minSocPct: 55 }), 20)).toBe(false);
    expect(ranShort(outage({ minSocPct: null }), 20)).toBe(false);
  });

  it('adds up count, time, energy, lowest charge and shortfalls', () => {
    const s = outageStats(
      [
        outage({ id: 1 }),
        outage({
          id: 2,
          start: '2026-11-17T12:00:00+03:30',
          durationMinutes: 90,
          batteryKwh: 1,
          minSocPct: 20,
        }),
      ],
      20,
    );
    expect(s).toMatchObject({
      count: 2,
      totalMinutes: 210,
      longestMinutes: 120,
      batteryKwh: 3,
      short: 1,
      lowest: { pct: 20, date: '2026-11-17' },
    });
  });
});

describe('week charge chart', () => {
  const days = lastDays(TODAY, 7);

  it('covers the last seven days ending today', () => {
    expect(days[0]).toBe('2026-11-12');
    expect(days[6]).toBe(TODAY);
  });

  it('draws the line from the frames, the lowest point and the outage band', () => {
    const o = outage({
      start: `${addDays(TODAY, -2)}T16:30:00+03:30`,
      end: `${addDays(TODAY, -2)}T18:30:00+03:30`,
    });
    const chart = socChart(
      days.map((d) => ({ date: d, frames: mockFrames(d, NOW).frames, gaps: [] })),
      [o],
      TODAY,
    );
    expect(chart.line.startsWith('M')).toBe(true);
    expect(chart.lowest?.pct).toBeLessThanOrEqual(100);
    expect(chart.outages).toHaveLength(1);
    // 2 hours of a 7-day axis
    expect(chart.outages[0]!.width).toBeCloseTo((2 / 24 / 7) * 100, 1);
    expect(chart.nowLeft).toBeGreaterThan(0);
  });

  it('leaves a hole where a day has no frames', () => {
    const chart = socChart(
      days.map((d, i) => ({ date: d, frames: i === 3 ? [] : mockFrames(d, NOW).frames, gaps: [] })),
      [],
      TODAY,
    );
    // the line is made of several separate strokes
    expect((chart.line.match(/M/g) ?? []).length).toBeGreaterThan(1);
  });
});
