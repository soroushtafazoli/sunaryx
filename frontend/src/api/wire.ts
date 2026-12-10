import { uiStore } from '@/settings/store';
import type {
  EnergyDaysView,
  EnergyDto,
  EnergyYearDto,
  IsoDate,
  OutageLoadSource,
  SettingsDto,
  Theme,
} from './types';

// Adapters between the backend's documents and the shapes the UI works with.

/** "16:30:00" → 16.5 */
export function timeOnlyToHours(t: string): number {
  const [h = '0', m = '0', s = '0'] = t.split(':');
  return Number(h) + Number(m) / 60 + Number(s) / 3600;
}

/** 16.5 → "16:30:00" */
export function hoursToTimeOnly(hours: number): string {
  const total = Math.round(hours * 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(total / 60) % 24)}:${p(total % 60)}:00`;
}

/** GET/PUT /api/v1/settings → `SettingsResponse` (backend/src/Sunaryx.Api/Endpoints/SettingsEndpoints.cs). */
export interface SettingsWire {
  settings: {
    plantName?: string | null;
    tariff: { pricePerKwh: number; currency: string; isConfirmed: boolean };
    reserveSocPct: number;
    outageLoad: { auto: boolean; manualW: number };
    outageSchedule: { enabled: boolean; start: string; durationMinutes: number };
    theme: Theme;
    telegram: {
      linked: boolean;
      alerts: SettingsDto['telegram']['alerts'];
      quietHours: { enabled: boolean; start: string; end: string };
    };
  };
  outageLoad: { loadW: number; source: OutageLoadSource; sampleCount: number };
  dataSource: string;
}

export function settingsFromWire(w: SettingsWire): SettingsDto {
  const s = w.settings;
  return {
    // the plant's profile is not a setting: it comes from the data source and is mirrored in the UI store
    profile: uiStore.getState().profile,
    tariffPerKwh: s.tariff.pricePerKwh,
    tariffCurrency: s.tariff.currency,
    tariffConfirmed: s.tariff.isConfirmed,
    outageSchedule: {
      enabled: s.outageSchedule.enabled,
      startHour: timeOnlyToHours(s.outageSchedule.start),
      durationHours: s.outageSchedule.durationMinutes / 60,
    },
    reserveSocPct: s.reserveSocPct,
    outageLoad: {
      auto: s.outageLoad.auto,
      kw: (s.outageLoad.auto ? w.outageLoad.loadW : s.outageLoad.manualW) / 1000,
    },
    theme: s.theme,
    telegram: {
      linked: s.telegram.linked,
      quietHours: {
        enabled: s.telegram.quietHours.enabled,
        startHour: timeOnlyToHours(s.telegram.quietHours.start),
        endHour: timeOnlyToHours(s.telegram.quietHours.end),
      },
      alerts: s.telegram.alerts,
    },
    dataSource: w.dataSource === 'solarman-cloud' ? 'solarman-cloud' : 'simulator',
  };
}

/** The document to PUT: the current one with the form's fields laid over it (unknown fields are kept). */
export function settingsToWire(next: SettingsDto, current: SettingsWire): SettingsWire['settings'] {
  const c = current.settings;
  return {
    ...c,
    tariff: { ...c.tariff, pricePerKwh: next.tariffPerKwh, isConfirmed: next.tariffConfirmed },
    reserveSocPct: next.reserveSocPct,
    outageLoad: {
      auto: next.outageLoad.auto,
      manualW: next.outageLoad.auto ? c.outageLoad.manualW : next.outageLoad.kw * 1000,
    },
    outageSchedule: {
      enabled: next.outageSchedule.enabled,
      start: hoursToTimeOnly(next.outageSchedule.startHour),
      durationMinutes: Math.round(next.outageSchedule.durationHours * 60),
    },
    theme: next.theme,
    telegram: {
      ...c.telegram,
      alerts: next.telegram.alerts,
      quietHours: {
        enabled: next.telegram.quietHours.enabled,
        start: hoursToTimeOnly(next.telegram.quietHours.startHour),
        end: hoursToTimeOnly(next.telegram.quietHours.endHour),
      },
    },
  };
}

/** GET /api/v1/energy/days */
export interface EnergyDaysWire {
  monitoringStart?: IsoDate | null;
  peakPowerKw?: number;
  days: { date: IsoDate; missing: boolean; totals: EnergyDto | null }[];
}

/** Daily rows flattened for the pages. Outages are not part of the daily record (use /outages). */
export function energyDaysFromWire(w: EnergyDaysWire): EnergyDaysView {
  return {
    monitoringStart: w.monitoringStart ?? null,
    peakPowerKw: w.peakPowerKw ?? 0,
    days: w.days.map((d) => ({
      date: d.date,
      missing: d.missing,
      productionKwh: d.totals?.productionKwh ?? null,
      exportKwh: d.totals?.exportKwh ?? null,
      importKwh: d.totals?.importKwh ?? null,
      consumptionKwh: d.totals?.consumptionKwh ?? null,
      chargeKwh: d.totals?.chargeKwh ?? null,
      dischargeKwh: d.totals?.dischargeKwh ?? null,
      pv1Kwh: d.totals?.pv1Kwh ?? null,
      pv2Kwh: d.totals?.pv2Kwh ?? null,
    })),
  };
}

/** GET /api/v1/energy/years */
export interface EnergyYearsWire {
  years: EnergyYearDto[];
}
