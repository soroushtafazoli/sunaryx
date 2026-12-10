import { addDays, tehranDate } from '@/lib/dates';
import { apiGet, apiRequest, ApiError } from './client';
import { DEMO_SCENARIOS, scenarioInstant } from './demoScenarios';
import type { ScenarioId } from './demoScenarios';
import { mockEnergyDays, mockEnergyYears, demoEnergy } from './mock/history';
import { mockLive } from './mock/live';
import { mockAcknowledgeAlarm, mockAlarms, mockDevices, mockSaveSettings, mockSettings } from './mock/plant';
import { mockFrames, mockOutage, mockOutageLog, mockReadings, mockSimToday } from './mock/today';
import type {
  AlarmDto,
  DeviceDto,
  EnergyDaysView,
  EnergyYearDto,
  IsoDate,
  LiveResponse,
  OutageDetail,
  OutagesResponse,
  ReadingMetric,
  ReadingsResponse,
  SettingsDto,
  TodayResponse,
} from './types';
import { energyDaysFromWire, settingsFromWire, settingsToWire } from './wire';
import type { EnergyDaysWire, EnergyYearsWire, SettingsWire } from './wire';

export interface SunaryxApi {
  live(signal?: AbortSignal): Promise<LiveResponse>;
  /** One day's frames (GET /frames), default today. */
  frames(date?: IsoDate): Promise<TodayResponse>;
  energyDays(from: IsoDate, to: IsoDate): Promise<EnergyDaysView>;
  /** Lifetime sums per year (GET /energy/years). */
  energyYears(): Promise<EnergyYearDto[]>;
  /** GET /outages: the outage log with the typical outage load. */
  outageLog(from: IsoDate, to: IsoDate): Promise<OutagesResponse>;
  /** GET /outages/{id}: one outage with its frames. */
  outage(id: number): Promise<OutageDetail>;
  readings(metric: ReadingMetric, date?: IsoDate): Promise<ReadingsResponse>;
  devices(): Promise<DeviceDto[]>;
  alarms(): Promise<AlarmDto[]>;
  acknowledgeAlarm(id: string): Promise<void>;
  settings(): Promise<SettingsDto>;
  saveSettings(next: SettingsDto): Promise<SettingsDto>;
}

const ALARM_DAYS = 90;

/** Bound to one fixture so a retry can never fetch data for a different scenario. */
export function createDemoApi(id: ScenarioId): SunaryxApi {
  const scenario = DEMO_SCENARIOS[id];
  const now = scenarioInstant(scenario);
  const today = scenario.date;
  const current = demoEnergy(today, mockSimToday(now, scenario).point);
  return {
    live: async () => mockLive(now, scenario),
    frames: async (date) => mockFrames(date ?? today, now, scenario),
    energyDays: async (from, to) => {
      const view = mockEnergyDays(from, to, now);
      if (today >= from && today <= to) view.days.push(current);
      return view;
    },
    energyYears: async () => mockEnergyYears(now, current),
    outageLog: async (from, to) => mockOutageLog(from, to, now, scenario),
    outage: async (outageId) => {
      const found = mockOutage(outageId, now, scenario);
      if (!found) throw new ApiError(404, 'Outage does not exist in this scenario');
      return found;
    },
    readings: async (metric, date) => mockReadings(metric, date ?? today, now, scenario),
    devices: async () => mockDevices(now),
    alarms: async () => mockAlarms(now, id),
    acknowledgeAlarm: async (alarmId) => {
      if (!mockAlarms(now, id).some((alarm) => alarm.id === alarmId))
        throw new ApiError(404, 'Alarm does not exist in this scenario');
      mockAcknowledgeAlarm(alarmId, now, id);
    },
    settings: async () => mockSettings(),
    saveSettings: async (next) => mockSaveSettings(next),
  };
}

/** What the backend serves. */
export const sunaryxApi: SunaryxApi = {
  live: (signal) => apiGet<LiveResponse>('/live', undefined, signal),
  frames: (date) => apiGet<TodayResponse>('/frames', date ? { date } : undefined),
  energyDays: async (from, to) =>
    energyDaysFromWire(await apiGet<EnergyDaysWire>('/energy/days', { from, to })),
  energyYears: async () => (await apiGet<EnergyYearsWire>('/energy/years')).years,
  outageLog: (from, to) => apiGet<OutagesResponse>('/outages', { from, to }),
  outage: (id) => apiGet<OutageDetail>(`/outages/${id}`),
  readings: (metric, date) => apiGet<ReadingsResponse>(`/readings/${metric}`, date ? { date } : undefined),
  devices: async () => (await apiGet<{ devices: DeviceDto[] }>('/devices')).devices,
  alarms: async () => {
    const to = todayIso();
    const from = addDays(to, -ALARM_DAYS);
    return (await apiGet<{ alarms: AlarmDto[] }>('/alarms', { from, to })).alarms;
  },
  acknowledgeAlarm: (id) => apiRequest<void>('POST', `/alarms/${encodeURIComponent(id)}/acknowledge`),
  settings: async () => settingsFromWire(await apiGet<SettingsWire>('/settings')),
  saveSettings: async (next) => {
    const current = await apiGet<SettingsWire>('/settings');
    return settingsFromWire(
      await apiRequest<SettingsWire>('PUT', '/settings', { body: settingsToWire(next, current) }),
    );
  },
};

const todayIso = (): IsoDate => tehranDate(new Date());

export { ApiError, apiGet, apiRequest } from './client';
export type * from './types';
