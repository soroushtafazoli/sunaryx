import { uiStore } from '@/settings/store';
import {
  energyDaysFromWire,
  hoursToTimeOnly,
  settingsFromWire,
  settingsToWire,
  timeOnlyToHours,
} from './wire';
import type { SettingsWire } from './wire';

const wire: SettingsWire = {
  settings: {
    plantName: null,
    tariff: { pricePerKwh: 5500, currency: 'IRT', isConfirmed: false },
    reserveSocPct: 20,
    outageLoad: { auto: true, manualW: 1100 },
    outageSchedule: { enabled: true, start: '16:30:00', durationMinutes: 120 },
    theme: 'auto',
    telegram: {
      linked: false,
      alerts: {
        outage: true,
        heavyLoad: true,
        preOutage: true,
        strings: true,
        offline: true,
        inverter: true,
        daily: false,
      },
      quietHours: { enabled: true, start: '23:00:00', end: '07:00:00' },
    },
  },
  outageLoad: { loadW: 1250, source: 'learned', sampleCount: 6 },
  dataSource: 'solarman-cloud',
};

describe('time-of-day conversion', () => {
  it('round-trips the backend TimeOnly format', () => {
    expect(timeOnlyToHours('16:30:00')).toBe(16.5);
    expect(hoursToTimeOnly(16.5)).toBe('16:30:00');
    expect(hoursToTimeOnly(timeOnlyToHours('07:15:00'))).toBe('07:15:00');
  });
});

describe('settings adapter', () => {
  it('maps the backend document to the UI settings (hours, kW, learned outage load)', () => {
    uiStore.setProfile('export-sale');
    const s = settingsFromWire(wire);
    expect(s).toMatchObject({
      profile: 'export-sale',
      tariffPerKwh: 5500,
      tariffConfirmed: false,
      outageSchedule: { enabled: true, startHour: 16.5, durationHours: 2 },
      outageLoad: { auto: true, kw: 1.25 },
      dataSource: 'solarman-cloud',
    });
    expect(s.telegram.quietHours).toEqual({ enabled: true, startHour: 23, endHour: 7 });
  });

  it('writes changes back onto the stored document and keeps what the form does not know', () => {
    const next = { ...settingsFromWire(wire), tariffPerKwh: 6000, tariffConfirmed: true };
    const doc = settingsToWire(
      { ...next, outageSchedule: { enabled: true, startHour: 17, durationHours: 1.5 } },
      wire,
    );
    expect(doc.tariff).toEqual({ pricePerKwh: 6000, currency: 'IRT', isConfirmed: true });
    expect(doc.outageSchedule).toEqual({ enabled: true, start: '17:00:00', durationMinutes: 90 });
    expect(doc.telegram.linked).toBe(false);
    expect(doc.outageLoad.manualW).toBe(1100); // auto stays on, the stored manual value is untouched
  });
});

describe('energy days adapter', () => {
  it('flattens the totals and keeps missing days as nulls', () => {
    const { days: rows, monitoringStart } = energyDaysFromWire({
      monitoringStart: '2026-09-11',
      peakPowerKw: 5,
      days: [
        { date: '2026-11-16', missing: true, totals: null },
        {
          date: '2026-11-17',
          missing: false,
          totals: {
            productionKwh: 31.3,
            exportKwh: 29,
            importKwh: 0.1,
            consumptionKwh: 1,
            chargeKwh: 1,
            dischargeKwh: 0.2,
            pv1Kwh: null,
            pv2Kwh: null,
            exportRatio: 0.93,
            selfSufficiency: null,
          },
        },
      ],
    });
    expect(monitoringStart).toBe('2026-09-11');
    expect(rows[0]).toMatchObject({ missing: true, productionKwh: null });
    expect(rows[1]).toMatchObject({ missing: false, productionKwh: 31.3, exportKwh: 29, pv1Kwh: null });
  });
});
