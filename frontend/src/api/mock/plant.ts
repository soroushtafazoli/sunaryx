import { demoWindow } from '../demoScenarios';
import { demoRate, market, rememberRate, sampleRates } from '@/lib/market';
import { addDays, isoAt, tehranDate, tehranHourNow } from '@/lib/dates';
import type { AlarmDto, DeviceDto, SettingsDto } from '../types';

export function mockDevices(now: Date = new Date()): DeviceDto[] {
  const date = tehranDate(now);
  const hour = tehranHourNow(now);
  return [
    {
      id: 'logger-1',
      kind: 'collector',
      model: 'Demo data logger',
      firmwareVersion: null,
      status: 'online',
      lastSeenAt: isoAt(date, Math.max(0, hour - 1 / 60)),
      signalStrengthPct: 72,
    },
    {
      id: 'inverter-1',
      kind: 'inverter',
      model: 'Demo hybrid inverter',
      firmwareVersion: null,
      status: 'online',
      lastSeenAt: isoAt(date, hour),
      signalStrengthPct: null,
    },
  ];
}

const acknowledged = new Map<string, string>();

export function mockAlarms(now: Date = new Date(), scope = 'test'): AlarmDto[] {
  const today = tehranDate(now);
  const point = (id: string, code: string, message: string, at: string): AlarmDto => ({
    id,
    deviceId: 'inverter-1',
    code,
    message,
    severity: 'info',
    startedAt: at,
    endedAt: at,
    active: false,
    acknowledgedAt: acknowledged.get(`${scope}:${id}`) ?? null,
  });
  return [
    point('a3', '12', '045 CT Error', isoAt(today, 9.8)),
    point('a2', '0', '113 Overtemperature Derating', isoAt(addDays(today, -4), 13.97)),
    point('a1', '1', '002 Grid Undervoltage', isoAt(addDays(today, -6), 6.5)),
  ];
}

export function mockAcknowledgeAlarm(id: string, now: Date, scope: string): void {
  acknowledged.set(`${scope}:${id}`, now.toISOString());
}

let settings: SettingsDto = defaultSettings();

/** Calculation defaults shared by the demo scenarios. Telemetry and display preferences are independent. */
export function demoCalculationDefaults() {
  return {
    tariffPerKwh: sampleRates[market.currency],
    tariffCurrency: market.currency,
    tariffConfirmed: false,
    outageSchedule: { enabled: true, startHour: demoWindow.s, durationHours: 2 },
    reserveSocPct: 20,
    outageLoad: { auto: true, kw: 1.1 },
  };
}

function defaultSettings(): SettingsDto {
  return {
    profile: 'export-sale',
    ...demoCalculationDefaults(),
    tariffPerKwh: demoRate(),
    theme: 'auto',
    telegram: {
      linked: false,
      quietHours: { enabled: true, startHour: 23, endHour: 7 },
      alerts: {
        outage: true,
        heavyLoad: true,
        preOutage: true,
        strings: true,
        offline: true,
        inverter: true,
        daily: false,
      },
    },
    dataSource: 'simulator',
  };
}

export function mockSettings(): SettingsDto {
  return structuredClone(settings);
}

/** In-memory only: lets the settings page be built and tested before PUT /settings exists. */
export function mockSaveSettings(next: SettingsDto): SettingsDto {
  rememberRate(next.tariffPerKwh);
  settings = structuredClone({
    ...next,
    profile: 'export-sale',
    dataSource: 'simulator',
    reserveSocPct: Math.max(20, next.reserveSocPct),
  });
  return mockSettings();
}

export function resetMockSettings(): void {
  settings = defaultSettings();
}
