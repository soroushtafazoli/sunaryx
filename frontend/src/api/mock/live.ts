import { TZ, isoAt } from '@/lib/dates';
import type { DemoScenario } from '../demoScenarios';
import type { LiveResponse } from '../types';
import { demoEnergy } from './history';
import { mockSettings } from './plant';
import { mockOutageLog, mockSimToday, readingsAt, toFrame } from './today';
import { batteryRuntime, DEMO_BACKUP_LIMIT_KW } from '@/lib/batteryRuntime';

export function mockLive(now: Date = new Date(), scenario?: DemoScenario): LiveResponse {
  const { day, hour, date, point } = mockSimToday(now, scenario);
  let p = point;
  let index = Math.floor(hour * 12 + 1e-8);
  while (p.gap && index > 0) p = day.pts[--index]!;
  const f = toFrame(p, date);
  const settings = mockSettings();
  const loadW = p.outage
    ? -Math.min(0, f.batteryW)
    : mockOutageLog(null, null, now, scenario).typicalLoad.loadW;
  const runtime = batteryRuntime({
    soc: f.socPct === null ? null : f.socPct / 100,
    reserve: settings.reserveSocPct / 100,
    capacityKwh: day.CAP,
    loadKw: loadW / 1000,
    maxOutputKw: DEMO_BACKUP_LIMIT_KW,
  });
  const totals = demoEnergy(date, p);
  const ageSeconds = Math.round((hour - p.h) * 3600);
  return {
    source: 'mock',
    plant: {
      id: 'demo-plant',
      name: 'Rooftop plant',
      profile: day.profile,
      peakPowerKw: day.KWP,
      batteryCapacityKwh: day.CAP,
      batteryReserveSocPct: day.RES * 100,
      timeZone: TZ,
    },
    observedAt: f.t,
    serverTime: isoAt(date, hour),
    ageSeconds,
    isStale: point.gap || ageSeconds > 900,
    power: {
      pvW: f.pvW,
      pv1W: f.pv1W,
      pv2W: f.pv2W,
      loadW: f.loadW,
      batteryW: f.batteryW,
      gridW: f.gridW,
      batterySocPct: f.socPct,
      gridState: f.gridState,
    },
    today: {
      productionKwh: totals.productionKwh!,
      exportKwh: totals.exportKwh!,
      importKwh: totals.importKwh!,
      consumptionKwh: totals.consumptionKwh!,
      chargeKwh: totals.chargeKwh!,
      dischargeKwh: totals.dischargeKwh!,
      pv1Kwh: totals.pv1Kwh,
      pv2Kwh: totals.pv2Kwh,
      exportRatio: p.ePv > 0.05 ? p.eExp / p.ePv : null,
      selfSufficiency: null,
    },
    readings: readingsAt(p),
    backup:
      runtime.availableKwh === null
        ? null
        : {
            usableKwh: runtime.availableKwh,
            loadW,
            loadBasis: p.outage ? 'current-load' : 'typical-outage-load',
            timeLeftMinutes: runtime.hours === null ? null : Math.round(runtime.hours * 60),
          },
    income: {
      amount: Number(
        (totals.exportKwh! * settings.tariffPerKwh).toFixed(settings.tariffCurrency === 'IRT' ? 0 : 2),
      ),
      currency: settings.tariffCurrency ?? 'IRT',
      pricePerKwh: settings.tariffPerKwh,
      isApproximate: !settings.tariffConfirmed,
    },
  };
}
