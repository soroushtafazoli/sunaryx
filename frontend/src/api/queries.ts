import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useScenarioId } from './demoScenarios';
import { createDemoApi, sunaryxApi } from './index';
import { USE_MOCKS } from './mode';
import { socketStore } from './socketState';
import type { IsoDate, ReadingMetric, SettingsDto } from './types';

const makeKeys = (scope: readonly string[]) => ({
  live: [...scope, 'live'] as const,
  frames: (date: IsoDate | 'today') => [...scope, 'frames', date] as const,
  energyDays: (from: IsoDate, to: IsoDate) => [...scope, 'energy', 'days', from, to] as const,
  energyYears: [...scope, 'energy', 'years'] as const,
  outages: [...scope, 'outages'] as const,
  outageLog: (from: IsoDate, to: IsoDate) => [...scope, 'outages', 'log', from, to] as const,
  outage: (id: number) => [...scope, 'outages', id] as const,
  readings: (metric: ReadingMetric, date: IsoDate | 'today') => [...scope, 'readings', metric, date] as const,
  devices: [...scope, 'devices'] as const,
  alarms: [...scope, 'alarms'] as const,
  settings: [...scope, 'settings'] as const,
});

export const queryKeys = makeKeys(['private']);

function useSource() {
  const scenario = useScenarioId();
  return useMemo(
    () =>
      import.meta.env.MODE === 'demo' || USE_MOCKS
        ? { keys: makeKeys(['demo', scenario]), api: createDemoApi(scenario) }
        : { keys: queryKeys, api: sunaryxApi },
    [scenario],
  );
}

export function useLive() {
  const { keys, api } = useSource();
  return useQuery({
    queryKey: keys.live,
    queryFn: ({ signal }) => api.live(signal),
    refetchInterval: USE_MOCKS ? false : () => (socketStore.get() === 'connected' ? 60_000 : 30_000),
    staleTime: USE_MOCKS ? Infinity : 15_000,
  });
}

export function useOutageLog(from: IsoDate, to: IsoDate) {
  const { keys, api } = useSource();
  return useQuery({
    queryKey: keys.outageLog(from, to),
    queryFn: () => api.outageLog(from, to),
    refetchInterval: USE_MOCKS ? false : 120_000,
  });
}

export function useOutage(id: number) {
  const { keys, api } = useSource();
  return useQuery({ queryKey: keys.outage(id), queryFn: () => api.outage(id), staleTime: 600_000 });
}

export function useToday() {
  const { keys, api } = useSource();
  return useQuery({
    queryKey: keys.frames('today'),
    queryFn: () => api.frames(),
    refetchInterval: USE_MOCKS ? false : 60_000,
  });
}

export function useFrames(date: IsoDate, isToday: boolean, enabled = true) {
  const { keys, api } = useSource();
  return useQuery({
    enabled,
    queryKey: keys.frames(isToday ? 'today' : date),
    queryFn: () => api.frames(isToday ? undefined : date),
    refetchInterval: isToday && !USE_MOCKS ? 60_000 : false,
    staleTime: isToday ? 0 : 600_000,
  });
}

export function useFramesOf(dates: IsoDate[], today: IsoDate) {
  const { keys, api } = useSource();
  return useQueries({
    queries: dates.map((date) => ({
      queryKey: keys.frames(date === today ? 'today' : date),
      queryFn: () => api.frames(date === today ? undefined : date),
      refetchInterval: date === today && !USE_MOCKS ? 60_000 : (false as const),
      staleTime: date === today ? 0 : 600_000,
    })),
  });
}

export function useEnergyDays(from: IsoDate, to: IsoDate, enabled = true) {
  const { keys, api } = useSource();
  return useQuery({ enabled, queryKey: keys.energyDays(from, to), queryFn: () => api.energyDays(from, to) });
}

export function useEnergyYears() {
  const { keys, api } = useSource();
  return useQuery({ queryKey: keys.energyYears, queryFn: () => api.energyYears() });
}

export function useReadings(metric: ReadingMetric, date: IsoDate, isToday: boolean) {
  const { keys, api } = useSource();
  return useQuery({
    queryKey: keys.readings(metric, isToday ? 'today' : date),
    queryFn: () => api.readings(metric, isToday ? undefined : date),
    refetchInterval: isToday && !USE_MOCKS ? 300_000 : false,
    staleTime: isToday ? 0 : 600_000,
  });
}

export function useDevices() {
  const { keys, api } = useSource();
  return useQuery({
    queryKey: keys.devices,
    queryFn: () => api.devices(),
    refetchInterval: USE_MOCKS ? false : 300_000,
  });
}

export function useAlarms() {
  const { keys, api } = useSource();
  return useQuery({
    queryKey: keys.alarms,
    queryFn: () => api.alarms(),
    refetchInterval: USE_MOCKS ? false : 300_000,
  });
}

export function useSettings() {
  const { keys, api } = useSource();
  return useQuery({ queryKey: keys.settings, queryFn: () => api.settings() });
}

export function useAcknowledgeAlarm() {
  const qc = useQueryClient();
  const { keys, api } = useSource();
  return useMutation({
    mutationFn: (id: string) => api.acknowledgeAlarm(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.alarms }),
  });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  const { keys, api } = useSource();
  return useMutation({
    scope: { id: 'settings' },
    mutationFn: async (change: (current: SettingsDto) => SettingsDto) => {
      // Apply each edit to the latest successful settings when its turn starts.
      const current = USE_MOCKS
        ? await api.settings()
        : (qc.getQueryData<SettingsDto>(keys.settings) ?? (await api.settings()));
      return api.saveSettings(change(current));
    },
    onSuccess: (saved) => {
      qc.setQueryData(keys.settings, saved);
      if (USE_MOCKS) {
        // Preferences are tab-local and shared intentionally. Scenario data still has its own cache keys.
        void qc.invalidateQueries({ queryKey: ['demo'] });
      } else {
        void qc.invalidateQueries({ queryKey: keys.live });
        void qc.invalidateQueries({ queryKey: keys.outages });
      }
    },
  });
}
