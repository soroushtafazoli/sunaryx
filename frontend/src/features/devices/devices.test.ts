import type { AlarmDto, EnergyDayDto, OutageRecord } from '@/api/types';
import { buildEvents, missingRuns, stringGap, stringGaps, voltageChart } from './model';
import type { EventInput } from './model';

const alarm = (over: Partial<AlarmDto> = {}): AlarmDto => ({
  id: 'a1',
  deviceId: 'inv',
  code: '12',
  message: '045 CT Error',
  severity: 'info',
  startedAt: '2026-11-18T09:48:00+03:30',
  endedAt: '2026-11-18T09:48:00+03:30',
  active: false,
  acknowledgedAt: null,
  ...over,
});

const outage = (over: Partial<OutageRecord> = {}): OutageRecord => ({
  id: 10,
  start: '2026-11-16T16:30:00+03:30',
  end: '2026-11-16T18:30:00+03:30',
  ongoing: false,
  durationMinutes: 120,
  batteryKwh: 2,
  solarKwh: 0,
  energyUsedKwh: 2,
  minSocPct: 55,
  peakLoadW: 1400,
  averageLoadW: 1000,
  ...over,
});

const day = (date: string, missing: boolean): EnergyDayDto => ({
  date,
  missing,
  productionKwh: missing ? null : 30,
  exportKwh: missing ? null : 28,
  importKwh: missing ? null : 0,
  consumptionKwh: missing ? null : 1,
  chargeKwh: null,
  dischargeKwh: null,
  pv1Kwh: missing ? null : 15,
  pv2Kwh: missing ? null : 14,
});

const input = (over: Partial<EventInput> = {}): EventInput => ({
  alarms: [],
  outages: [],
  gaps: [],
  days: [],
  monitoringStart: '2026-09-11',
  stringGapPct: 0,
  tariffConfirmed: true,
  tariff: 5500,
  exp: true,
  reservePct: 20,
  today: '2026-11-18',
  gridState: 'exporting',
  observedAt: '2026-11-18T12:15:00+03:30',
  alarmsUncertain: false,
  ...over,
});

describe('strings', () => {
  it('reports how far PV2 trails PV1, and nothing while there is too little energy or no data', () => {
    expect(stringGap(10, 9.2)).toBeCloseTo(8);
    expect(stringGap(10, 10.5)).toBe(0);
    expect(stringGap(0.1, 0)).toBe(0);
    expect(stringGap(null, 3)).toBe(0);
  });

  it('gives the weekly gaps only when the source has per-string daily data', () => {
    expect(stringGaps([day('2026-11-17', false), day('2026-11-18', false)])).toHaveLength(2);
    expect(stringGaps([{ ...day('2026-11-17', false), pv1Kwh: null, pv2Kwh: null }])).toBeNull();
  });
});

describe('days without data', () => {
  it('joins consecutive missing days into one run and ignores days before monitoring', () => {
    const runs = missingRuns(
      [
        day('2026-09-05', true),
        day('2026-10-21', true),
        day('2026-10-22', true),
        day('2026-10-23', true),
        day('2026-10-26', false),
        day('2026-11-02', true),
      ],
      '2026-09-11',
    );
    expect(runs).toEqual([
      { from: '2026-10-21', to: '2026-10-23', days: 3 },
      { from: '2026-11-02', to: '2026-11-02', days: 1 },
    ]);
  });
});

describe('events', () => {
  it('preserves active, ended and point alarm status independently of acknowledgement', () => {
    const ev = buildEvents(
      input({
        alarms: [
          alarm({ acknowledgedAt: '2026-11-18T10:00:00+03:30' }),
          alarm({
            id: 'a2',
            active: true,
            endedAt: null,
            startedAt: '2026-11-12T13:58:00+03:30',
            acknowledgedAt: '2026-11-13T08:00:00+03:30',
          }),
          alarm({ id: 'a3', endedAt: '2026-11-18T10:30:00+03:30', severity: 'fault' }),
        ],
        outages: [outage()],
        tariffConfirmed: false,
      }),
    );
    expect(ev.find((e) => e.id === 'alarm-a2')).toMatchObject({ status: 'active' });
    expect(ev.find((e) => e.id === 'alarm-a1')).toMatchObject({ status: 'unknown' });
    expect(ev.find((e) => e.id === 'alarm-a3')).toMatchObject({ status: 'history', severity: 'fault' });
    expect(
      buildEvents(
        input({
          alarms: [alarm({ active: true, endedAt: null })],
          alarmsUncertain: true,
        }),
      )[0]?.status,
    ).toBe('unknown');
  });

  it('adds a "battery ran short" or "heavy load" event to an outage, never both', () => {
    const short = buildEvents(input({ outages: [outage({ minSocPct: 20 })] }));
    expect(short.map((e) => e.kind).sort()).toEqual(['outage', 'short']);
    const heavy = buildEvents(input({ outages: [outage({ peakLoadW: 3100 })] }));
    expect(heavy.map((e) => e.kind).sort()).toEqual(['heavy', 'outage']);
    const both = buildEvents(input({ outages: [outage({ minSocPct: 20, peakLoadW: 3100 })] }));
    expect(both.map((e) => e.kind).sort()).toEqual(['outage', 'short']);
  });

  it('keeps an ongoing outage open, ignores tiny gaps and warns about string imbalance', () => {
    const ev = buildEvents(
      input({
        outages: [outage({ ongoing: true, end: null, durationMinutes: null })],
        gridState: 'outage',
        gaps: [
          { from: '2026-11-18T09:05:00+03:30', to: '2026-11-18T09:50:00+03:30', minutes: 45 },
          { from: '2026-11-18T10:00:00+03:30', to: '2026-11-18T10:10:00+03:30', minutes: 10 },
        ],
        stringGapPct: 6,
      }),
    );
    expect(ev.find((e) => e.kind === 'outage')?.status).toBe('active');
    expect(ev.filter((e) => e.kind === 'gap')).toHaveLength(1);
    expect(ev.find((e) => e.kind === 'strings')).toMatchObject({
      gapPct: 6,
      status: 'active',
      cat: 'analytics',
    });
  });

  it('shows the tariff notice only for an export plant with an unconfirmed tariff', () => {
    expect(buildEvents(input({ tariffConfirmed: false })).some((e) => e.kind === 'tariff')).toBe(true);
    expect(buildEvents(input({ tariffConfirmed: false, exp: false })).some((e) => e.kind === 'tariff')).toBe(
      false,
    );
    expect(buildEvents(input({ tariffConfirmed: true })).some((e) => e.kind === 'tariff')).toBe(false);
  });

  it('keeps an unclosed outage uncertain when current grid evidence is missing', () => {
    const ev = buildEvents(
      input({
        outages: [outage({ ongoing: true, end: null, durationMinutes: null })],
        gridState: null,
      }),
    );
    expect(ev[0]).toMatchObject({ cat: 'grid', status: 'unknown', severity: 'warning' });
  });
});

describe('grid voltage chart', () => {
  const end = Date.parse('2026-11-18T12:00:00+03:30');
  const at = (minsAgo: number, value = 229) => ({
    t: new Date(end - minsAgo * 60000).toISOString(),
    value,
  });
  const every = (from: number, to: number, step = 10) => {
    const out = [];
    for (let m = from; m >= to; m -= step) out.push(at(m));
    return out;
  };

  it('draws one unbroken line for continuous readings', () => {
    const c = voltageChart(every(600, 0), end, []);
    expect((c.path.match(/M/g) ?? []).length).toBe(1);
    expect(c.gaps).toEqual([{ left: 0, width: expect.closeTo(((1440 - 600) / 1440) * 100, 1) }]);
  });

  it('breaks the line at an outage and shades it, without calling it a data gap', () => {
    const pts = [...every(1000, 400), ...every(100, 0)];
    const o = outage({
      start: new Date(end - 390 * 60000).toISOString(),
      end: new Date(end - 110 * 60000).toISOString(),
    });
    const c = voltageChart(pts, end, [o]);
    expect((c.path.match(/M/g) ?? []).length).toBe(2);
    expect(c.outages).toHaveLength(1);
    expect(c.outages[0]!.minutes).toBe(280);
    expect(c.gaps.filter((g) => g.left > 0)).toHaveLength(0);
  });

  it('hatches a silence that no outage explains and marks a spike above the limit', () => {
    const pts = [...every(1400, 800), ...every(500, 0), at(300, 254.3)];
    const c = voltageChart(pts, end, []);
    expect((c.path.match(/M/g) ?? []).length).toBe(2);
    expect(c.gaps).toHaveLength(1);
    expect(c.spike?.volts).toBe(254.3);
  });
});
