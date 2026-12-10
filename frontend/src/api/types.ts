// Wire types for the Sunaryx REST API (/api/v1). JSON is camelCase; enums are kebab-case strings.
// Units everywhere: W, kWh, %, °C, V, Hz. Battery power > 0 = charging, grid power > 0 = selling.
// These mirror the backend's DTOs (Sunaryx.Api/Endpoints). `src/api/mock` produces the same shapes for the demo.

/** ISO-8601 timestamp with the plant's UTC offset, e.g. "2026-11-18T11:30:00+03:30". */
export type IsoDateTime = string;
/** Calendar day in the plant's time zone, "yyyy-MM-dd". */
export type IsoDate = string;

export type PlantProfile = 'export-sale' | 'self-consumption';
export type GridState = 'unknown' | 'exporting' | 'importing' | 'idle' | 'outage';
/** current-load: grid is down, the house's real draw · typical-outage-load: grid is up, the configured/learned load. */
export type BackupLoadBasis = 'current-load' | 'typical-outage-load';

// ---------------------------------------------------------------- GET /api/v1/live

export interface PlantSummary {
  id: string;
  name: string;
  profile: PlantProfile;
  peakPowerKw: number;
  batteryCapacityKwh: number | null;
  batteryReserveSocPct: number | null;
  timeZone: string;
}

export interface PowerNow {
  pvW: number;
  pv1W: number | null;
  pv2W: number | null;
  loadW: number;
  /** > 0 charging, < 0 discharging. */
  batteryW: number;
  /** > 0 exporting (selling), < 0 importing. */
  gridW: number;
  batterySocPct: number | null;
  gridState: GridState;
}

/** Counters since local midnight (kWh). */
export interface EnergyToday {
  productionKwh: number;
  exportKwh: number;
  importKwh: number;
  consumptionKwh: number;
  chargeKwh: number;
  dischargeKwh: number;
  pv1Kwh: number | null;
  pv2Kwh: number | null;
  /** Share of production sold (0–1). */
  exportRatio: number | null;
  /** Share of consumption not bought (0–1); only for the self-consumption profile. */
  selfSufficiency: number | null;
}

/** The same counters for any period (day / month / year totals). */
export type EnergyDto = EnergyToday;

export interface Readings {
  batteryTemperatureC: number | null;
  inverterTemperatureC: number | null;
  gridVoltageV: number | null;
  gridFrequencyHz: number | null;
}

export interface BackupNow {
  usableKwh: number;
  loadW: number;
  loadBasis: BackupLoadBasis;
  /** Minutes until the reserve is reached; null = the load is fully covered by solar. */
  timeLeftMinutes: number | null;
}

export interface IncomeNow {
  amount: number;
  currency: string;
  pricePerKwh: number;
  isApproximate: boolean;
}

export interface LiveResponse {
  source: string;
  plant: PlantSummary;
  observedAt: IsoDateTime;
  serverTime: IsoDateTime;
  ageSeconds: number;
  isStale: boolean;
  power: PowerNow;
  today: EnergyToday;
  readings: Readings;
  backup: BackupNow | null;
  income: IncomeNow | null;
}

// ---------------------------------------------------------------- frames, energy, outages, devices, settings

/** One power sample (5-min cadence). A missing frame is a gap — never interpolated. Mirrors backend `FrameDto`. */
export interface FrameDto {
  /** Plant-local time with the UTC offset. */
  t: IsoDateTime;
  pvW: number;
  pv1W: number | null;
  pv2W: number | null;
  loadW: number;
  batteryW: number;
  gridW: number;
  socPct: number | null;
  gridState: GridState;
}

/** A stretch without frames (logger offline). */
export interface GapDto {
  from: IsoDateTime;
  to: IsoDateTime;
  minutes: number;
}

export interface TimeSpan {
  from: IsoDateTime;
  to: IsoDateTime;
}

/** GET /api/v1/frames?date= (default today). */
export interface TodayResponse {
  date: IsoDate;
  timeZone: string;
  frames: FrameDto[];
  gaps: GapDto[];
}

/** One day of GET /api/v1/energy/days, flattened for the pages (the wire nests the numbers under `totals`). */
export interface EnergyDayDto {
  date: IsoDate;
  /** True when the cloud returned no daily record; all numbers are then null. */
  missing: boolean;
  productionKwh: number | null;
  exportKwh: number | null;
  importKwh: number | null;
  consumptionKwh: number | null;
  chargeKwh: number | null;
  dischargeKwh: number | null;
  pv1Kwh: number | null;
  pv2Kwh: number | null;
}

/** GET /api/v1/energy/days?from=&to= */
export interface EnergyDaysView {
  /** First day with a record; earlier dates are "before monitoring", not missing. Null while nothing is stored. */
  monitoringStart: IsoDate | null;
  peakPowerKw: number;
  days: EnergyDayDto[];
}

/** One year of GET /api/v1/energy/years: the sum of the days that have data. */
export interface EnergyYearDto {
  year: number;
  totals: EnergyDto;
  daysWithData: number;
  daysMissing: number;
}

export type DeviceKind = 'inverter' | 'collector' | 'battery' | 'meter';
export type DeviceStatus = 'online' | 'offline' | 'alarm';

/** GET /api/v1/devices */
export interface DeviceDto {
  id: string;
  kind: DeviceKind;
  model: string;
  firmwareVersion: string | null;
  status: DeviceStatus;
  lastSeenAt: IsoDateTime | null;
  /** Wi-Fi signal as 0–100 (the API gives no dBm); null for devices without Wi-Fi. */
  signalStrengthPct: number | null;
}

export type AlarmSeverity = 'info' | 'warning' | 'fault';

/** GET /api/v1/alarms — newest first. Solarman reports only the last trigger time, so its alarms are point events. */
export interface AlarmDto {
  id: string;
  deviceId: string;
  /** The source's own code; the text to show is `message` (as the inverter reports it, not translated). */
  code: string;
  message: string;
  severity: AlarmSeverity;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime | null;
  active: boolean;
  /** When the owner marked it as seen; null = not yet. */
  acknowledgedAt: IsoDateTime | null;
}

export type ReadingMetric =
  'grid-voltage' | 'grid-frequency' | 'battery-temperature' | 'inverter-temperature';

/** GET /api/v1/readings/{metric}?date= — slow measurements from the live polls (absent while the grid is down). */
export interface ReadingsResponse {
  metric: ReadingMetric;
  unit: string;
  date: IsoDate;
  points: { t: IsoDateTime; value: number }[];
}

/** One entry of GET /api/v1/outages. */
export interface OutageRecord {
  /** Start instant in Unix seconds. */
  id: number;
  start: IsoDateTime;
  end: IsoDateTime | null;
  ongoing: boolean;
  durationMinutes: number | null;
  batteryKwh: number;
  solarKwh: number;
  energyUsedKwh: number;
  minSocPct: number | null;
  peakLoadW: number;
  averageLoadW: number | null;
}

/** GET /api/v1/outages/{id}: the outage with the frames from its start to just after its end. */
export interface OutageDetail {
  outage: OutageRecord;
  loadProfile: FrameDto[];
}

export type OutageLoadSource = 'manual' | 'learned' | 'default';

/** GET /api/v1/outages?from=&to= — newest first. */
export interface OutagesResponse {
  typicalLoad: { loadW: number; source: OutageLoadSource; sampleCount: number };
  outages: OutageRecord[];
  /** First day with complete outage-log coverage, when the source can guarantee it. */
  coverageStart?: IsoDate;
}

export type Theme = 'auto' | 'light' | 'dark';

/** GET/PUT /api/v1/settings */
export interface SettingsDto {
  profile: PlantProfile;
  tariffPerKwh: number;
  tariffCurrency?: string;
  tariffConfirmed: boolean;
  outageSchedule: { enabled: boolean; startHour: number; durationHours: number };
  reserveSocPct: number;
  outageLoad: { auto: boolean; kw: number };
  theme: Theme;
  telegram: {
    linked: boolean;
    quietHours: { enabled: boolean; startHour: number; endHour: number };
    alerts: Record<
      'outage' | 'heavyLoad' | 'preOutage' | 'strings' | 'offline' | 'inverter' | 'daily',
      boolean
    >;
  };
  dataSource: 'solarman-cloud' | 'simulator';
}

/** RFC 9457 problem details, as returned by ASP.NET Core (`TypedResults.Problem`). */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
}
