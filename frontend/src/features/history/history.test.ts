import { mockEnergyDays } from '@/api/mock/history';
import { mockFrames, mockOutageLog } from '@/api/mock/today';
import type { EnergyToday, FrameDto, OutageRecord } from '@/api/types';
import { addDays } from '@/lib/dates';
import { toCsv, CSV_HEADER } from './csv';
import { dayCurve } from './dayCurve';
import { aggregate, buildRows, groupByMonth, niceMax, periodBounds, step } from './model';
import type { Ctx } from './model';

const NOW = new Date('2026-11-18T08:00:00Z'); // 11:30 on Wednesday 18 Nov 2026 in Tehran
const TODAY = '2026-11-18';
const view = mockEnergyDays(addDays(TODAY, -400), TODAY, NOW);
const ctx = (over: Partial<Ctx> = {}): Ctx => ({
  lang: 'en',
  today: TODAY,
  todayUntil: 11.5,
  kwp: 5,
  profile: 'export-sale',
  monitoringStart: view.monitoringStart,
  ...over,
});

describe('period bounds', () => {
  it('a week starts on Saturday in Persian and on Monday in English', () => {
    expect(periodBounds('week', TODAY, 'fa')).toEqual(['2026-11-14', '2026-11-20']);
    expect(periodBounds('week', TODAY, 'en')).toEqual(['2026-11-16', '2026-11-22']);
  });

  it('months and years follow the reader’s calendar', () => {
    expect(periodBounds('month', TODAY, 'en')).toEqual(['2026-11-01', '2026-11-30']);
    // 27 Aban 1405 → the Jalali month runs 23 Oct – 21 Nov
    expect(periodBounds('month', TODAY, 'fa')).toEqual(['2026-10-23', '2026-11-21']);
    expect(periodBounds('year', TODAY, 'en')).toEqual(['2026-01-01', '2026-12-31']);
    const [from, to] = periodBounds('year', TODAY, 'fa');
    expect(from).toBe('2026-03-21'); // 1 Farvardin 1405
    expect(to >= '2027-03-19' && to <= '2027-03-20').toBe(true);
  });

  it('steps back and forward by whole periods', () => {
    expect(step('month', TODAY, -1, 'en')).toBe('2026-10-31');
    expect(step('month', '2026-10-31', 1, 'en')).toBe('2026-11-01');
    expect(step('week', TODAY, -1, 'en')).toBe('2026-11-15');
    expect(step('day', TODAY, -1, 'en')).toBe('2026-11-17');
  });
});

describe('rows and sums', () => {
  const log = mockOutageLog(null, null, NOW);
  const todayTotals: EnergyToday = {
    productionKwh: 12,
    exportKwh: 11,
    importKwh: 0,
    consumptionKwh: 1,
    chargeKwh: 0.5,
    dischargeKwh: 0.1,
    pv1Kwh: 6,
    pv2Kwh: 6,
    exportRatio: 0.9,
    selfSufficiency: null,
  };
  const rows = buildRows('2026-08-01', '2026-11-30', view.days, log.outages, todayTotals, ctx());
  const by = (d: string) => rows.find((r) => r.date === d)!;

  it('tells apart before monitoring, missing, data, today and future', () => {
    expect(by('2026-08-15').status).toBe('before');
    expect(by(addDays(TODAY, -40)).status).toBe('missing'); // the demo's 5-day gap
    expect(by(addDays(TODAY, -2)).status).toBe('data');
    expect(by(TODAY)).toMatchObject({ status: 'data', today: true, prod: 12, sold: 11 });
    expect(by('2026-11-25').status).toBe('future');
  });

  it('gives every monitored day the clear-sky energy for the model', () => {
    const clear = by(addDays(TODAY, -3)).clear;
    expect(clear).toBeGreaterThan(25);
    expect(clear).toBeLessThan(40);
  });

  it('sums only days with data and counts the missing ones', () => {
    const a = aggregate(rows.filter((r) => r.date >= '2026-10-01' && r.date <= '2026-10-31'));
    const withData = rows.filter(
      (r) => r.date >= '2026-10-01' && r.date <= '2026-10-31' && r.status === 'data',
    );
    expect(a.n).toBe(withData.length);
    expect(a.prod).toBeCloseTo(
      withData.reduce((s, r) => s + r.prod, 0),
      5,
    );
    expect(a.missing.length).toBeGreaterThan(0);
    expect(a.m).toBe(31);
  });

  it('keeps today out of "best day" and groups by month of the display calendar', () => {
    expect(aggregate(rows).best?.today).toBe(false);
    const en = groupByMonth(rows, 'en');
    expect(en.map((g) => g.month)).toEqual([8, 9, 10, 11]);
    const fa = groupByMonth(rows, 'fa');
    expect(fa[0]!.year).toBe(1405);
  });
});

describe('chart helpers', () => {
  it('rounds the y axis up to a tidy maximum', () => {
    expect(niceMax(34)).toBe(40);
    expect(niceMax(0.5)).toBe(5);
    expect(niceMax(480)).toBe(500);
  });

  it('draws a day as separate runs: a gap in the frames is a hole, not a line', () => {
    const full = mockFrames(addDays(TODAY, -2), NOW);
    const cut: FrameDto[] = full.frames.filter(
      (f) => f.t.slice(11, 16) < '10:00' || f.t.slice(11, 16) >= '11:00',
    );
    const whole = dayCurve(full.frames, [], {
      date: addDays(TODAY, -2),
      kwp: 5,
      profile: 'export-sale',
      outages: [],
      isToday: false,
    });
    const holed = dayCurve(
      cut,
      [{ from: `${full.date}T10:00:00+03:30`, to: `${full.date}T11:00:00+03:30`, minutes: 60 }],
      {
        date: addDays(TODAY, -2),
        kwp: 5,
        profile: 'export-sale',
        outages: [],
        isToday: false,
      },
    );
    expect((whole.area.match(/M/g) ?? []).length).toBeLessThan((holed.area.match(/M/g) ?? []).length);
    expect(holed.gaps).toEqual([{ s: 10, e: 11 }]);
    expect(whole.peak?.kw).toBe(Math.max(...full.frames.map((frame) => frame.pvW)) / 1000);
    expect(whole.nowHour).toBeNull();
    expect(
      dayCurve(full.frames, [], {
        date: full.date,
        kwp: 5,
        profile: 'export-sale',
        outages: [],
        isToday: true,
      }).nowHour,
    ).toBeGreaterThan(23);
  });
});

describe('metric history', () => {
  it('distinguishes an explicit zero export from unavailable export and from an ambiguous legacy zero', () => {
    const date = '2026-11-17';
    const day = view.days.find((row) => row.date === date)!;
    const rows = buildRows(date, date, [{ ...day, exportKwh: 0, productionKwh: null }], [], null, ctx());
    expect(rows[0]).toMatchObject({ status: 'missing', sold: 0 });
    expect(aggregate(rows).sold).toBe(0);
    expect(toCsv(rows).split('\n')[1]?.split(',').slice(2, 4)).toEqual(['', '0.00']);
    expect(buildRows(date, date, [{ ...day, exportKwh: null }], [], null, ctx())[0]?.sold).toBeNull();
    expect(
      buildRows(date, date, [{ ...day, exportKwh: 0 }], [], null, ctx({ ambiguousCounters: true }))[0]?.sold,
    ).toBeNull();
  });

  it('keeps measured production zero and an explicitly missing day distinct for legacy HTTP sources', () => {
    const date = '2026-11-17';
    const recorded = { ...view.days.find((row) => row.date === date)!, productionKwh: 0, exportKwh: 0 };
    const rows = (patch: Partial<typeof recorded>, ambiguousCounters: boolean) =>
      buildRows(date, date, [{ ...recorded, ...patch }], [], null, ctx({ ambiguousCounters }));

    expect(rows({}, false)[0]).toMatchObject({ status: 'data', prod: 0, sold: 0 });
    expect(rows({}, true)[0]).toMatchObject({ status: 'data', prod: 0, sold: null });
    expect(rows({ missing: true }, true)[0]).toMatchObject({ status: 'missing', sold: null });
    expect(toCsv(rows({}, false)).split('\n')[1]?.split(',').slice(2, 4)).toEqual(['0.00', '0.00']);
  });

  it('adds demo provenance as ordinary CSV columns and preserves the private export schema', () => {
    const date = '2026-11-17';
    const rows = buildRows(date, date, view.days, [], null, ctx());
    const [header, data] = toCsv(rows, 'grid-outage')
      .replace(/^\uFEFF/, '')
      .split('\n');
    expect(header?.split(',')).toEqual([...CSV_HEADER, 'data_source', 'demo_scenario']);
    expect(data?.split(',').slice(-2)).toEqual(['synthetic', 'grid-outage']);
    expect(
      toCsv(rows)
        .replace(/^\uFEFF/, '')
        .split('\n')[0],
    ).toBe(CSV_HEADER.join(','));
  });

  it('clips and unions outages across midnight, even with no production data, and stops ongoing time at the observation', () => {
    const day = '2026-11-17';
    const ongoing: OutageRecord = {
      id: 2,
      start: `${day}T23:30:00+03:30`,
      end: null,
      ongoing: true,
      durationMinutes: null,
      batteryKwh: 1,
      solarKwh: 0,
      energyUsedKwh: 1,
      minSocPct: 55,
      peakLoadW: 900,
      averageLoadW: 800,
    };
    const contained = {
      ...ongoing,
      id: 3,
      start: `${day}T23:45:00+03:30`,
      end: `${TODAY}T00:15:00+03:30`,
      ongoing: false,
      durationMinutes: 30,
    };
    const rows = buildRows(
      '2026-11-15',
      TODAY,
      [],
      [ongoing, contained],
      null,
      ctx({
        todayUntil: 0.75,
        outageCoverageStart: '2026-11-16',
      }),
    );
    expect(rows.map((r) => r.outageHours)).toEqual([null, 0, 0.5, 0.75]);
    expect(rows.every((r) => r.status === 'missing')).toBe(true);
    expect(aggregate(rows)).toMatchObject({ outageMinutes: 75, n: 0 });
    expect(aggregate(rows).outages).toHaveLength(2);
  });
});

describe('csv', () => {
  it('lists days with data, marks missing and partial days, and skips the rest', () => {
    const rows = buildRows('2026-11-10', '2026-11-20', view.days, [], null, ctx());
    const csv = toCsv(rows);
    const lines = csv.replace(String.fromCharCode(0xfeff), '').split(String.fromCharCode(10));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(lines).toHaveLength(1 + 9); // 10–18 Nov; the future days are left out
    expect(lines[9]).toMatch(/^2026-11-18,1405-08-27,/);
    expect(lines[9]).toMatch(/,missing$|,partial$/);
  });
});
