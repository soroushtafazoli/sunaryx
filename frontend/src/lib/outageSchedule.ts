import type { SettingsDto } from '@/api/types';

/** Local hours relative to the day of the start. An end of 25.5 means 01:30 the following day. */
export interface OutageWindow {
  s: number;
  e: number;
}

export function scheduledWindow(schedule: SettingsDto['outageSchedule'] | undefined): OutageWindow | null {
  if (!schedule?.enabled || schedule.durationHours <= 0) return null;
  return { s: schedule.startHour, e: schedule.startHour + schedule.durationHours };
}

export function scheduledHours(window: OutageWindow | null): number | null {
  return window && window.e > window.s ? window.e - window.s : null;
}
