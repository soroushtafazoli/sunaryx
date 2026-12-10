import { addDays, isoAt, tehranDate } from '@/lib/dates';
import { simulateDay } from './sim';
import type { SimDay, SimPoint } from './sim';
import type { EnergyDayDto, EnergyDaysView, EnergyYearDto, IsoDate, OutageRecord } from '../types';

// The 69 preceding synthetic days use the same power/energy model as the current scenario.
const MONITORED_DAYS = 69;
const KWP = 5;

const rand = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const unix = (iso: string) => Math.round(Date.parse(iso) / 1000);

interface DayRecord {
  day: EnergyDayDto;
  sim: SimDay | null;
  outages: OutageRecord[];
}

export function demoEnergy(date: IsoDate, p?: SimPoint): EnergyDayDto {
  const value = (n: number | undefined) => (n === undefined ? null : round(n, 3));
  return {
    date,
    missing: !p,
    productionKwh: value(p?.ePv),
    exportKwh: value(p?.eExp),
    importKwh: value(p?.eImp),
    consumptionKwh: value(p?.eLoad),
    chargeKwh: value(p?.eChg),
    dischargeKwh: value(p?.eDis),
    pv1Kwh: value(p?.ePv1),
    pv2Kwh: value(p?.ePv2),
  };
}

export function demoOutage(day: SimDay, date: IsoDate, hour: number): OutageRecord | null {
  const window = day.outage;
  if (!window || hour < window.s) return null;
  const ongoing = hour < window.e;
  const end = Math.min(hour, window.e);
  const last = day.pts[Math.floor(end * 12 + 1e-8)]!;
  const samples = day.pts.filter((p) => p.h >= window.s && p.h <= end);
  const start = isoAt(date, window.s);
  const duration = Math.round((end - window.s) * 60);
  const used = last.eOutSolar + last.eOutBatt;
  return {
    id: unix(start),
    start,
    end: ongoing ? null : isoAt(date, end),
    ongoing,
    durationMinutes: ongoing ? null : duration,
    batteryKwh: round(last.eOutBatt, 3),
    solarKwh: round(last.eOutSolar, 3),
    energyUsedKwh: round(used, 3),
    minSocPct: round(Math.min(...samples.map((p) => p.soc)) * 100, 1),
    peakLoadW: Math.round(Math.max(0, ...samples.filter((p) => p.outage).map((p) => p.load)) * 1000),
    averageLoadW: duration > 0 ? Math.round((used * 60_000) / duration) : null,
  };
}

let cached: { today: IsoDate; records: Map<IsoDate, DayRecord> } | undefined;

function monitoredRecords(now: Date) {
  const today = tehranDate(now);
  if (cached?.today === today) return cached.records;
  const records = new Map<IsoDate, DayRecord>();
  let soc = 0.54;
  for (let ago = MONITORED_DAYS; ago >= 1; ago--) {
    const date = addDays(today, -ago);
    const random = rand(14051 + ago * 7919);
    const weather = random();
    const weatherFactor = weather < 0.68 ? 0.91 + random() * 0.09 : 0.42 + random() * 0.46;
    const start = [10, 12, 14, 16.5, 18.5, 20][Math.floor(random() * 6)]!;
    const outage = random() < 0.62 ? { s: start, e: start + 2 } : null;
    const sim = simulateDay('export-sale', { date, outage, weatherFactor, initialSoc: soc });
    const close = sim.pts[288]!;
    soc = close.soc;
    const missing = ago >= 38 && ago <= 42;
    const event = demoOutage(sim, date, 24);
    records.set(date, {
      day: demoEnergy(date, missing ? undefined : close),
      sim: missing ? null : sim,
      outages: event ? [event] : [],
    });
  }
  cached = { today, records };
  return records;
}

export const mockPastDay = (date: IsoDate, now: Date) => monitoredRecords(now).get(date)?.sim;

export const monitoredSince = (now: Date = new Date()): IsoDate => addDays(tehranDate(now), -MONITORED_DAYS);

/** Daily records for [from, to] (inclusive); days outside the monitored period are not returned. */
export function mockEnergyDays(from: IsoDate, to: IsoDate, now: Date = new Date()): EnergyDaysView {
  return {
    monitoringStart: monitoredSince(now),
    peakPowerKw: KWP,
    days: [...monitoredRecords(now).values()].map((r) => r.day).filter((d) => d.date >= from && d.date <= to),
  };
}

/** Lifetime sums per year (the days that have data). */
export function mockEnergyYears(now: Date = new Date(), current?: EnergyDayDto): EnergyYearDto[] {
  const byYear = new Map<number, EnergyYearDto>();
  const days = [...monitoredRecords(now).values()].map((r) => r.day);
  if (current) days.push(current);
  for (const day of days) {
    const year = Number(day.date.slice(0, 4));
    const y = byYear.get(year) ?? {
      year,
      totals: {
        productionKwh: 0,
        exportKwh: 0,
        importKwh: 0,
        consumptionKwh: 0,
        chargeKwh: 0,
        dischargeKwh: 0,
        pv1Kwh: 0,
        pv2Kwh: 0,
        exportRatio: null,
        selfSufficiency: null,
      },
      daysWithData: 0,
      daysMissing: 0,
    };
    if (day.missing) y.daysMissing += 1;
    else {
      y.daysWithData += 1;
      y.totals.productionKwh = round(y.totals.productionKwh + (day.productionKwh ?? 0));
      y.totals.exportKwh = round(y.totals.exportKwh + (day.exportKwh ?? 0));
      y.totals.importKwh = round(y.totals.importKwh + (day.importKwh ?? 0));
      y.totals.consumptionKwh = round(y.totals.consumptionKwh + (day.consumptionKwh ?? 0));
      y.totals.chargeKwh = round(y.totals.chargeKwh + (day.chargeKwh ?? 0));
      y.totals.pv1Kwh = round((y.totals.pv1Kwh ?? 0) + (day.pv1Kwh ?? 0));
      y.totals.pv2Kwh = round((y.totals.pv2Kwh ?? 0) + (day.pv2Kwh ?? 0));
      y.totals.dischargeKwh = round(y.totals.dischargeKwh + (day.dischargeKwh ?? 0));
    }
    byYear.set(year, y);
  }
  return [...byYear.values()].sort((a, b) => a.year - b.year);
}

/** Outages of the monitored days before today that overlap [from, to], newest first. */
export function mockPastOutages(from: IsoDate, to: IsoDate, now: Date = new Date()): OutageRecord[] {
  return [...monitoredRecords(now).values()]
    .flatMap((r) => r.outages)
    .filter((o) => o.start.slice(0, 10) <= to && (!o.end || o.end > isoAt(from, 0)))
    .sort((a, b) => b.start.localeCompare(a.start));
}
