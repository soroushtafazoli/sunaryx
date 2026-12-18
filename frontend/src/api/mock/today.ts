import { plantSite } from '@/lib/market';
import { TZ, addDays, isoAt, tehranDate, tehranHourNow } from '@/lib/dates';
import { demoWindow, type DemoScenario } from '../demoScenarios';
import type {
  FrameDto,
  GridState,
  IsoDate,
  OutageDetail,
  OutagesResponse,
  ReadingMetric,
  ReadingsResponse,
  TodayResponse,
} from '../types';
import { demoOutage, mockPastDay, mockPastOutages, monitoredSince } from './history';
import { mockSettings } from './plant';
import { simulateDay } from './sim';
import type { SimDay, SimPoint } from './sim';

const GAP: [number, number] = [9.25, 10];

export function mockSimToday(now: Date, scenario?: DemoScenario) {
  const date = scenario?.date ?? tehranDate(now);
  const hour = scenario?.hour ?? tehranHourNow(now);
  const prior = mockPastDay(addDays(date, -1), now);
  const day = simulateDay('export-sale', {
    date,
    outage: scenario ? scenario.outage : demoWindow,
    clouds: scenario?.weather === 'cloudy',
    initialSoc: prior?.pts[288]?.soc,
    gap: GAP,
  });
  const point = day.pts[Math.min(288, Math.floor(hour * 12 + 1e-8))]!;
  return { day, hour, date, point };
}

export function gridStateOf(p: SimPoint): GridState {
  if (p.outage) return 'outage';
  if (p.grid > 0.001) return 'exporting';
  if (p.grid < -0.001) return 'importing';
  return 'idle';
}

export function toFrame(p: SimPoint, date: string): FrameDto {
  const pvW = Math.round(p.pv * 1000);
  const pv1W = Math.round(p.pv1 * 1000);
  return {
    t: isoAt(date, p.h),
    pvW,
    pv1W,
    pv2W: pvW - pv1W,
    loadW: Math.round(p.load * 1000),
    batteryW: Math.round(p.batt * 1000),
    gridW: Math.round(p.grid * 1000),
    socPct: Math.round(p.soc * 1000) / 10,
    gridState: gridStateOf(p),
  };
}

function framesOf(day: SimDay | null | undefined, date: IsoDate, hour: number): TodayResponse {
  return {
    date,
    timeZone: TZ,
    frames:
      day?.pts.filter((p) => p.h <= hour + 1e-8 && p.h < 24 && !p.gap).map((p) => toFrame(p, date)) ?? [],
    gaps:
      day?.gaps
        .filter(([a]) => hour > a)
        .map(([a, b]) => ({
          from: isoAt(date, a),
          to: isoAt(date, Math.min(b, hour)),
          minutes: Math.round((Math.min(b, hour) - a) * 60),
        })) ?? [],
  };
}

export function mockToday(now: Date = new Date(), scenario?: DemoScenario): TodayResponse {
  const { day, hour, date } = mockSimToday(now, scenario);
  return framesOf(day, date, hour);
}

export function mockFrames(date: IsoDate, now: Date = new Date(), scenario?: DemoScenario): TodayResponse {
  return date === tehranDate(now) ? mockToday(now, scenario) : framesOf(mockPastDay(date, now), date, 24);
}

export function mockOutageLog(
  from: IsoDate | null = null,
  to: IsoDate | null = null,
  now: Date = new Date(),
  scenario?: DemoScenario,
): OutagesResponse {
  const { day, hour, date } = mockSimToday(now, scenario);
  const current = demoOutage(day, date, hour);
  const start = from ?? '0000-01-01';
  const end = to ?? '9999-12-31';
  const past = mockPastOutages(start, end, now);
  const recent = mockPastOutages('0000-01-01', end, now).slice(0, 20);
  const s = mockSettings();
  const learned = s.outageLoad.auto && recent.length > 0;
  const loadW = learned
    ? recent.reduce((sum, o) => sum + (o.averageLoadW ?? 0), 0) / recent.length
    : s.outageLoad.kw * 1000;
  return {
    coverageStart: monitoredSince(now),
    typicalLoad: {
      loadW: Math.round(loadW),
      source: learned ? 'learned' : 'manual',
      sampleCount: learned ? recent.length : 0,
    },
    outages: current && date >= start && date <= end ? [current, ...past] : past,
  };
}

export function mockOutage(id: number, now: Date = new Date(), scenario?: DemoScenario): OutageDetail | null {
  const outage = mockOutageLog(null, null, now, scenario).outages.find((r) => r.id === id);
  if (!outage) return null;
  const date = outage.start.slice(0, 10);
  const { frames } = mockFrames(date, now, scenario);
  const loadProfile = frames.filter((f) => f.t >= outage.start && (outage.end === null || f.t <= outage.end));
  return { outage, loadProfile };
}

export function readingsAt(p: SimPoint) {
  return {
    batteryTemperatureC: Math.round(21 + p.pv * 0.7 + Math.abs(p.batt)),
    inverterTemperatureC: Math.round(27 + p.pv * 3.4 + Math.abs(p.batt) * 1.2),
    gridVoltageV: p.outage ? null : Math.round(plantSite.volts - 1.4 + 1.8 * Math.sin(p.h * 2.1)),
    gridFrequencyHz: p.outage ? null : plantSite.hz + 0.01,
  };
}

const readingKeys = {
  'battery-temperature': 'batteryTemperatureC',
  'inverter-temperature': 'inverterTemperatureC',
  'grid-voltage': 'gridVoltageV',
  'grid-frequency': 'gridFrequencyHz',
} as const;

export function mockReadings(
  metric: ReadingMetric,
  date: IsoDate,
  now: Date = new Date(),
  scenario?: DemoScenario,
): ReadingsResponse {
  const current = date === tehranDate(now) ? mockSimToday(now, scenario) : null;
  const day = current?.day ?? mockPastDay(date, now);
  const points = (day?.pts ?? []).flatMap((p, index) => {
    if (p.gap || p.h >= 24 || p.h > (current?.hour ?? 24) + 1e-8 || (index % 2 !== 0 && p !== current?.point))
      return [];
    const value = readingsAt(p)[readingKeys[metric]];
    return value === null ? [] : [{ t: isoAt(date, p.h), value }];
  });
  return {
    metric,
    date,
    unit: metric === 'grid-voltage' ? 'V' : metric === 'grid-frequency' ? 'Hz' : '°C',
    points,
  };
}
