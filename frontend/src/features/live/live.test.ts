import { DEMO_SCENARIOS, scenarioInstant } from '@/api/demoScenarios';
import { mockLive } from '@/api/mock/live';
import { mockOutageLog, mockToday } from '@/api/mock/today';
import { banner, currentSpan, expectedEnd, gridChip, nextOutage, outageRows, readiness } from './derive';
import type { DeriveCtx } from './derive';
import { buildDayModel, frameAt, linksOf, liveNow, skyAt } from './model';
import { chartReading, continuation, historicalPath, historicalPower } from './heroSeries';

/** Override a fixture clock to test replay transitions on the outage day. */
const fixture = (hour: number) => ({ ...DEMO_SCENARIOS['grid-outage'], hour });

function setup(hour: number) {
  const scenario = fixture(hour);
  const instant = scenarioInstant(scenario);
  const today = mockToday(instant, scenario);
  const live = mockLive(instant, scenario);
  const model = buildDayModel({
    date: today.date,
    profile: live.plant.profile,
    kwp: live.plant.peakPowerKw,
    capacityKwh: live.plant.batteryCapacityKwh,
    reservePct: live.plant.batteryReserveSocPct,
    frames: today.frames,
    gaps: today.gaps,
    simulated: true,
  });
  const ctx = (replay: boolean): DeriveCtx => ({
    m: model,
    now: replay ? frameAt(model, hour) : liveNow(model, live, hour),
    hour,
    sched: { s: 16.5, e: 18.5 },
    typicalKw: 1.1,
  });
  return { today, live, model, ctx };
}

describe('linksOf', () => {
  it('splits solar into battery, grid and house, and conserves power', () => {
    const L = linksOf({ pv: 4, load: 0.1, batt: 1, grid: 2.9 });
    expect(L['solar-battery']).toBeCloseTo(1);
    expect(L['solar-grid']).toBeCloseTo(2.9);
    expect(L['solar-home']).toBeCloseTo(0.1);
    expect(L['battery-home'] + L['grid-home']).toBe(0);
  });

  it('during an outage the battery feeds the house', () => {
    const L = linksOf({ pv: 0.4, load: 1.5, batt: -1.1, grid: 0 });
    expect(L['solar-home']).toBeCloseTo(0.4);
    expect(L['battery-home']).toBeCloseTo(1.1);
    expect(L['solar-grid']).toBe(0);
  });

  it('never assigns conversion losses or unexplained residuals to the house', () => {
    const L = linksOf({ pv: 4, load: 0.1, batt: 1, grid: 2 });
    expect(L['solar-home']).toBeCloseTo(0.1);
    expect(linksOf({ pv: 1, load: 0, batt: 0, grid: 0 })['solar-home']).toBe(0);
  });
});

describe('hero time series', () => {
  it('keeps negative battery power and restricts measured backup load to outages', () => {
    const { model } = setup(17.5);
    const during = chartReading(model, 17.5, 17.5)!;
    expect(historicalPower('battery', during, true)).toBeLessThan(0);
    expect(historicalPower('backup', during, true)).toBeGreaterThan(0);
    const normal = chartReading(model, 12, 12)!;
    expect(historicalPower('backup', normal, true)).toBeNull();
    expect(historicalPower('battery', { ...normal, batt: 0 }, false)).toBeNull();
    expect(historicalPower('export', { ...normal, grid: 0 }, false)).toBeNull();
    expect(historicalPower('export', { ...normal, grid: -1 }, true)).toBe(0);
  });

  it('breaks every historical overlay at gaps and never inspects frames after the replay cursor', () => {
    const { model } = setup(17.5);
    expect(chartReading(model, 9.5, 12)).toBeNull();
    expect(chartReading(model, 12.25, 12)).toBeNull();
    expect(chartReading(model, 9.1, 12)?.h).toBeLessThanOrEqual(9.1);
    const runs = historicalPath(
      model,
      model.pts.filter((p) => p.h <= 11),
      'export',
      true,
      String,
      String,
    );
    expect(runs).toHaveLength(2);
    expect(Number(runs[0]?.at(-1)?.split(' ')[0])).toBeLessThan(9.25);
    expect(Number(runs[1]?.[0]?.split(' ')[0])).toBeGreaterThanOrEqual(10);
  });

  it('models changing cloud transmission without reading future frames', () => {
    const { model } = setup(17.5);
    const asOf = frameAt(model, 10.5);
    const ratio = (h: number) => continuation(model, asOf, 'cloudy', h) / model.clear.at(h);
    expect(ratio(12)).toBeLessThan(ratio(13.5));
    expect(ratio(14.5)).toBeLessThan(ratio(15.75));
    const truncated = { ...model, pts: model.pts.filter((p) => p.h <= 10.5) };
    expect(continuation(truncated, asOf, 'cloudy', 14.5)).toBe(continuation(model, asOf, 'cloudy', 14.5));
  });
});

describe('skyAt', () => {
  it('follows the sun', () => {
    expect(skyAt(2, 6.5, 17)).toBe('night');
    expect(skyAt(6.5, 6.5, 17)).toBe('dawn');
    expect(skyAt(12, 6.5, 17)).toBe('day');
    expect(skyAt(16.5, 6.5, 17)).toBe('dusk');
    expect(skyAt(22, 6.5, 17)).toBe('night');
  });
});

describe('day model from the API frames', () => {
  it('rebuilds the day: counters grow, the dongle gap is a hole and does not count as frames', () => {
    const { model, today } = setup(11.5);
    expect(model.pts.length).toBe(today.frames.length);
    const before = frameAt(model, 6);
    const noon = frameAt(model, 11.5);
    expect(noon.ePv).toBeGreaterThan(before.ePv);
    expect(noon.eExp).toBeGreaterThan(0);
    const gap = frameAt(model, 9.3);
    expect(gap.gap).toBe(true);
    expect(gap.pv).toBe(0);
    expect(gap.ePv).toBeGreaterThan(0); // the last counters stay
    expect(model.lastH).toBeLessThanOrEqual(11.5);
  });

  it('the live moment takes power and counters from the snapshot', () => {
    const { model, live } = setup(11.5);
    const now = liveNow(model, live, 11.5);
    expect(now.pv).toBeCloseTo(live.power.pvW / 1000);
    expect(now.ePv).toBe(live.today.productionKwh);
    expect(now.eClear).toBeGreaterThan(now.ePv * 0.5);
  });
});

describe('export-plant states', () => {
  it('on a normal day the grid chip says selling and the battery is ready for a typical outage', () => {
    const { ctx } = setup(11.5);
    const c = ctx(false);
    expect(gridChip(c.now).s).toBe('sell');
    expect(banner(c, false)).toBeNull();
    const rd = readiness(c, false);
    expect(rd.hours).toBeGreaterThan(1);
    const next = nextOutage(c, false);
    expect(next.kind).toBe('today');
  });

  it('during the scheduled outage the banner counts down, then warns about the heater', () => {
    const early = setup(16.8).ctx(false);
    expect(early.now.outage).toBe(true);
    const b1 = banner(early, true);
    expect(b1?.kind).toBe('outage');
    const sp = currentSpan(early.m, 16.8, early.now)!;
    expect(sp.s).toBeCloseTo(16.5, 1);
    expect(expectedEnd(sp, early.sched)).toBe(18.5);

    const heater = setup(17.6).ctx(false);
    expect(heater.now.load).toBeGreaterThan(2);
    expect(banner(heater, true)?.kind).toBe('heavy');
  });

  it('keeps scheduled ends after midnight and recognizes the carry-over on the next day', () => {
    const sched = { s: 22.5, e: 25.5 };
    expect(expectedEnd({ s: 22.5, e: null }, sched)).toBe(25.5);
    expect(expectedEnd({ s: 0, e: null }, sched)).toBe(1.5);
    expect(expectedEnd({ s: 1.5, e: null }, sched)).toBeNull();
    expect(expectedEnd({ s: 0, e: null }, { s: 22.5, e: 24 })).toBeNull();
    expect(expectedEnd({ s: 0, e: 1 }, sched)).toBe(1);
  });

  it('shows "back to grid" for the first 20 minutes after the outage', () => {
    const { ctx } = setup(18.6);
    const c = ctx(false);
    expect(c.now.outage).toBe(false);
    const b = banner(c, false);
    expect(b?.kind).toBe('back');
    if (b?.kind === 'back') {
      expect(b.stats.usedKwh).toBeGreaterThan(1);
      expect(b.stats.minSoc).toBeLessThan(1);
    }
  });

  it('replaying the morning still sees the evening outage as upcoming, not as tomorrow', () => {
    const { model } = setup(17.5);
    const c: DeriveCtx = {
      m: model,
      now: frameAt(model, 12),
      hour: 12,
      sched: { s: 16.5, e: 18.5 },
      typicalKw: 1.1,
    };
    expect(nextOutage(c, false).kind).toBe('today');
    expect(banner(c, false)).toBeNull();
  });

  it('only uses the schedule and elapsed samples when replaying an outage that has since ended', () => {
    const scenario = fixture(19);
    const { model, today } = setup(scenario.hour);
    const log = mockOutageLog(null, null, scenarioInstant(scenario), scenario);
    const hour = 17.04;
    const now = frameAt(model, hour);
    const replay = { m: model, now, hour, sched: null, typicalKw: null };
    expect(currentSpan(model, hour, now)).toEqual({ s: 16.5, e: null });
    expect(banner(replay, true)).toMatchObject({ kind: 'outage', end: null });
    const [outage] = outageRows(replay, log.outages, false, today.date);
    expect(outage?.usedKwh).toBeCloseTo(now.eOutSolar + now.eOutBatt);
    expect(outage?.e).toBe(hour);
  });

  it('the outage log lists today first, with the replayed figures, then earlier ones', () => {
    const { ctx, today } = setup(17.5);
    const log = mockOutageLog(null, null, scenarioInstant(fixture(17.5)), fixture(17.5));
    const rows = outageRows(ctx(true), log.outages, false, today.date);
    expect(rows[0]?.ago).toBe(0);
    expect(rows[0]?.live).toBe(true);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows[1]?.ago).toBeGreaterThanOrEqual(1);
  });
});
