import { createDemoApi } from './index';
import { DEMO_SCENARIOS, SCENARIO_IDS, scenarioInstant } from './demoScenarios';
import { mockSimToday } from './mock/today';
import { resetMockSettings } from './mock/plant';
import { addDays, hourOfDay, isoAt } from '@/lib/dates';
import { batteryRuntime, DEMO_BACKUP_LIMIT_KW, DISCHARGE_EFFICIENCY } from '@/lib/batteryRuntime';
import { buildDayModel, frameAt, liveNow } from '@/features/live/model';
import { buildRows } from '@/features/history/model';
import { outageHours } from '@/features/history/metrics';

afterEach(() => {
  resetMockSettings();
  vi.unstubAllGlobals();
});

describe('deterministic public fixtures', () => {
  it('only exposes synthetic plant and device identities, without firmware metadata', async () => {
    const api = createDemoApi('sunny');
    expect((await api.live()).plant.id).toBe('demo-plant');
    const devices = await api.devices();
    expect(devices.map(({ lastSeenAt, ...device }) => ({ ...device, hasTimestamp: !!lastSeenAt }))).toEqual([
      {
        id: 'logger-1',
        kind: 'collector',
        model: 'Demo data logger',
        firmwareVersion: null,
        signalStrengthPct: 72,
        status: 'online',
        hasTimestamp: true,
      },
      {
        id: 'inverter-1',
        kind: 'inverter',
        model: 'Demo hybrid inverter',
        firmwareVersion: null,
        signalStrengthPct: null,
        status: 'online',
        hasTimestamp: true,
      },
    ]);
  });

  it.each(SCENARIO_IDS)('%s uses one clock, counters, state and readings throughout the app', async (id) => {
    const api = createDemoApi(id);
    const scenario = DEMO_SCENARIOS[id];
    const date = scenario.date;
    const fetch = vi.fn().mockRejectedValue(new Error('Unexpected request'));
    vi.stubGlobal('fetch', fetch);

    const [live, frames, energy, log, devices, voltage, temp] = await Promise.all([
      api.live(),
      api.frames(),
      api.energyDays(date, date),
      api.outageLog(date, date),
      api.devices(),
      api.readings('grid-voltage'),
      api.readings('battery-temperature'),
    ]);
    const latest = frames.frames.at(-1)!;
    expect(live.serverTime).toBe(isoAt(date, scenario.hour));
    expect(latest.t).toBe(live.observedAt);
    expect(latest.pvW).toBe(live.power.pvW);
    expect(latest.socPct).toBe(live.power.batterySocPct);
    expect(latest.gridState).toBe(live.power.gridState);
    expect(energy.days[0]?.productionKwh).toBe(live.today.productionKwh);
    expect(energy.days[0]?.exportKwh).toBe(live.today.exportKwh);
    expect(temp.points.at(-1)?.value).toBe(live.readings.batteryTemperatureC);
    expect(devices.every((device) => Date.parse(device.lastSeenAt!) <= Date.parse(live.serverTime))).toBe(
      true,
    );
    expect(frames.gaps).toHaveLength(1);
    expect(outageHours(date, log.outages, Date.parse(live.observedAt), true)).toBe(
      id === 'grid-outage' ? 1 : 0,
    );
    expect(
      batteryRuntime({
        soc: latest.socPct === null ? null : latest.socPct / 100,
        reserve: live.plant.batteryReserveSocPct === null ? null : live.plant.batteryReserveSocPct / 100,
        capacityKwh: live.plant.batteryCapacityKwh,
        maxOutputKw: DEMO_BACKUP_LIMIT_KW,
        loadKw: 1.1,
      }).availableKwh,
    ).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();

    if (id === 'grid-outage') {
      expect(latest).toMatchObject({ gridState: 'outage', gridW: 0 });
      expect(latest.loadW).toBeGreaterThan(2000);
      expect(latest.batteryW).toBeLessThan(-2000);
      expect(live.readings.gridVoltageV).toBeNull();
      const outage = log.outages[0]!;
      expect(outage).toMatchObject({ ongoing: true, end: null });
      expect(outage.batteryKwh + outage.solarKwh).toBeCloseTo(outage.energyUsedKwh, 2);
      expect((await api.outage(outage.id)).loadProfile.at(-1)).toEqual(latest);
      expect(Date.parse(voltage.points.at(-1)!.t)).toBeLessThan(Date.parse(outage.start));
    } else {
      expect(log.outages).toHaveLength(0);
      expect(latest.gridState).toBe(id === 'night' ? 'importing' : 'exporting');
      expect(voltage.points.at(-1)?.value).toBe(live.readings.gridVoltageV);
      expect(latest.pvW === 0).toBe(id === 'night');
    }
    expect(await createDemoApi(id).live()).toEqual(live);
  });

  it('distinguishes clouds, genuine zero and missing frames and compares the same model window', async () => {
    const cloud = createDemoApi('cloudy');
    const sunny = createDemoApi('sunny');
    const live = await cloud.live();
    const day = await cloud.frames();
    expect(live.power.pvW).toBeGreaterThan(0);
    expect(live.power.pvW).toBeLessThan((await sunny.live()).power.pvW / 2);
    const model = buildDayModel({
      date: day.date,
      profile: live.plant.profile,
      kwp: live.plant.peakPowerKw,
      capacityKwh: live.plant.batteryCapacityKwh,
      reservePct: live.plant.batteryReserveSocPct,
      frames: day.frames,
      gaps: day.gaps,
      simulated: true,
    });
    const h = hourOfDay(live.observedAt);
    const from = addDays(day.date, -1);
    const energy = await cloud.energyDays(from, day.date);
    const rows = buildRows(from, day.date, energy.days, [], live.today, {
      today: day.date,
      todayUntil: h,
      kwp: 5,
      profile: 'export-sale',
      lang: 'en',
      monitoringStart: energy.monitoringStart,
    });
    expect(rows[1]!.clear).toBeCloseTo(liveNow(model, live, h).eClear, 6);
    expect(rows[1]!.clear).toBeLessThan(model.clearEnergy(24));
    expect(frameAt(model, 2)).toMatchObject({ gap: false, pv: 0 });
    expect(frameAt(model, 9.5)).toMatchObject({ gap: true, gridKnown: false, outage: false, soc: null });
    expect((await cloud.frames(addDays(day.date, -40))).frames).toHaveLength(0);
  });

  it('conserves AC-equivalent power and energy and accounts for storage loss', () => {
    const scenario = DEMO_SCENARIOS['grid-outage'];
    const { day } = mockSimToday(scenarioInstant(scenario), scenario);
    for (const p of day.pts) {
      expect(p.pv - p.grid - p.batt).toBeCloseTo(p.load, 8);
      expect(p.ePv + p.eImp + p.eDis).toBeCloseTo(p.eLoad + p.eExp + p.eChg, 8);
    }
    const p = day.pts[17 * 12 + 6]!;
    const after = day.pts[17 * 12 + 7]!;
    expect(p.soc - after.soc).toBeCloseTo(-p.batt / 12 / day.CAP / DISCHARGE_EFFICIENCY, 8);
  });

  it('keeps preferences in the local adapter and acknowledgements scoped to their scenario', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const sunny = createDemoApi('sunny');
    const cloudy = createDemoApi('cloudy');
    const settings = await sunny.settings();
    await sunny.saveSettings({ ...settings, tariffPerKwh: 6500 });
    expect((await sunny.live()).income?.pricePerKwh).toBe(6500);
    expect((await cloudy.settings()).tariffPerKwh).toBe(6500);
    const alarm = (await sunny.alarms())[0]!;
    await sunny.acknowledgeAlarm(alarm.id);
    expect((await sunny.alarms())[0]).toMatchObject({
      active: alarm.active,
      acknowledgedAt: expect.any(String),
    });
    expect((await cloudy.alarms())[0]?.acknowledgedAt).toBeNull();
    await expect(sunny.acknowledgeAlarm('unknown')).rejects.toMatchObject({ status: 404 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
