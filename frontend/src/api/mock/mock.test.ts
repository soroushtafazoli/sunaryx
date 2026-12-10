import { addDays, tehranDate } from '@/lib/dates';
import { mockEnergyDays, mockEnergyYears, mockPastOutages } from './history';
import { mockLive } from './live';
import { mockSaveSettings, mockSettings, resetMockSettings } from './plant';
import { mockFrames, mockOutage, mockToday } from './today';

const NOW = new Date('2026-11-18T08:00:00Z'); // 11:30 in Tehran
const TODAY = tehranDate(NOW);

describe('mock data', () => {
  it('live follows the wire contract: W / kWh / %, grid + = selling, kebab-case enums', () => {
    const live = mockLive(NOW);
    expect(live.plant.profile).toBe('export-sale');
    expect(live.power.gridState).toBe('exporting');
    expect(live.power.gridW).toBeGreaterThan(0);
    expect(live.power.pv1W! + live.power.pv2W!).toBe(live.power.pvW);
    expect(live.observedAt).toMatch(/^2026-11-18T11:\d\d:\d\d\+03:30$/);
    expect(live.income?.amount).toBe(Math.round(live.today.exportKwh * live.income!.pricePerKwh));
    expect(live.backup?.loadBasis).toBe('typical-outage-load');
  });

  it("today's frames stop at 'now' and leave the dongle gap as a hole", () => {
    const today = mockToday(NOW);
    const hours = today.frames.map((f) => Number(f.t.slice(11, 13)) + Number(f.t.slice(14, 16)) / 60);
    expect(Math.max(...hours)).toBeLessThanOrEqual(11.5);
    expect(hours.some((h) => h >= 9.25 && h < 10)).toBe(false);
    expect(today.gaps).toHaveLength(1);
    expect(today.frames.find((f) => f.t.includes('T00:00'))?.pvW).toBe(0);
  });

  it('daily records: 69 monitored days, the 5-day gap is flagged missing with null numbers', () => {
    const { days, monitoringStart } = mockEnergyDays(addDays(TODAY, -100), TODAY, NOW);
    expect(monitoringStart).toBe(addDays(TODAY, -69));
    expect(days).toHaveLength(69);
    const missing = days.filter((d) => d.missing);
    expect(missing).toHaveLength(5);
    expect(missing.every((d) => d.productionKwh === null)).toBe(true);
    const clear = days.filter((d) => !d.missing).map((d) => d.productionKwh!);
    expect(Math.max(...clear)).toBeLessThan(40);
    expect(Math.max(...clear)).toBeGreaterThan(25);
  });

  it('yearly totals add up the daily rows', () => {
    const days = mockEnergyDays('2026-01-01', '2026-12-31', NOW).days.filter((d) => !d.missing);
    const years = mockEnergyYears(NOW).filter((y) => y.year === 2026);
    expect(years[0]!.totals.productionKwh).toBeCloseTo(
      days.reduce((s, d) => s + d.productionKwh!, 0),
      0,
    );
    expect(years[0]!.daysWithData).toBe(days.length);
  });

  it('retains independently recorded outages when production and load profiles are missing', () => {
    const outages = mockPastOutages(addDays(TODAY, -100), TODAY, NOW);
    const unavailable = new Set(
      mockEnergyDays(addDays(TODAY, -100), TODAY, NOW)
        .days.filter((d) => d.missing)
        .map((d) => d.date),
    );
    expect(outages.length).toBeGreaterThan(10);
    expect(outages.some((o) => unavailable.has(o.start.slice(0, 10)))).toBe(true);
    for (let i = 1; i < outages.length; i++) expect(outages[i - 1]!.start >= outages[i]!.start).toBe(true);
    for (const o of outages) {
      expect(o.end).not.toBeNull();
      expect(o.minSocPct).toBeLessThanOrEqual(100);
      const frames = mockOutage(o.id, NOW)!.loadProfile;
      if (unavailable.has(o.start.slice(0, 10))) {
        expect(frames).toHaveLength(0);
        continue;
      }
      expect(frames.length).toBeGreaterThan(5);
      expect(Math.max(...frames.map((f) => f.loadW))).toBeGreaterThanOrEqual(o.averageLoadW!);
    }
  });

  it('another day has a full curve scaled to that day, and a missing day has none', () => {
    const rec = mockEnergyDays(addDays(TODAY, -2), addDays(TODAY, -2), NOW).days[0]!;
    const frames = mockFrames(addDays(TODAY, -2), NOW).frames;
    expect(frames.length).toBeGreaterThan(280);
    const kwh = frames.reduce((s, f) => s + (f.pvW / 1000) * (5 / 60), 0);
    expect(kwh).toBeGreaterThan(rec.productionKwh! * 0.9);
    expect(kwh).toBeLessThan(rec.productionKwh! * 1.1);
    expect(mockFrames(addDays(TODAY, -40), NOW).frames).toHaveLength(0);
  });

  it('settings can be saved in memory', () => {
    resetMockSettings();
    const s = mockSettings();
    expect(s.tariffConfirmed).toBe(false);
    mockSaveSettings({ ...s, tariffPerKwh: 6000, tariffConfirmed: true });
    expect(mockSettings()).toMatchObject({ tariffPerKwh: 6000, tariffConfirmed: true });
    resetMockSettings();
  });
});
