import { mockEnergyDays, mockEnergyYears } from '@/api/mock/history';
import { mockLive } from '@/api/mock/live';
import { mockAlarms, mockDevices, mockSettings } from '@/api/mock/plant';
import { mockFrames, mockOutage, mockOutageLog, mockReadings, mockToday } from '@/api/mock/today';
import type { ReadingMetric } from '@/api/types';
import { addDays, tehranDate } from '@/lib/dates';
import { hoursToTimeOnly } from '@/api/wire';
import type { SettingsWire } from '@/api/wire';

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The settings document as the backend serves it (the demo defaults). */
export function settingsDoc(): SettingsWire {
  const s = mockSettings();
  return {
    settings: {
      tariff: { pricePerKwh: s.tariffPerKwh, currency: 'IRT', isConfirmed: s.tariffConfirmed },
      reserveSocPct: s.reserveSocPct,
      outageLoad: { auto: true, manualW: 1100 },
      outageSchedule: {
        enabled: s.outageSchedule.enabled,
        start: hoursToTimeOnly(s.outageSchedule.startHour),
        durationMinutes: s.outageSchedule.durationHours * 60,
      },
      theme: s.theme,
      telegram: {
        linked: false,
        alerts: s.telegram.alerts,
        quietHours: {
          enabled: s.telegram.quietHours.enabled,
          start: hoursToTimeOnly(s.telegram.quietHours.startHour),
          end: hoursToTimeOnly(s.telegram.quietHours.endHour),
        },
      },
    },
    outageLoad: { loadW: 1100, source: 'learned', sampleCount: 5 },
    dataSource: 'simulator',
  };
}

export interface FakeApi {
  /** The requests made so far: "METHOD /path?query". */
  calls: string[];
  /** Bodies of PUT requests, parsed. */
  puts: unknown[];
}

/**
 * The API as the real backend would answer, built from the demo data at the pinned clock (11:30 on 18 Nov 2026).
 * Returns the recorded calls so a test can check what the page sent.
 */
export function fakeApi(dataSource: SettingsWire['dataSource'] = 'simulator'): {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
} & FakeApi {
  const calls: string[] = [];
  const puts: unknown[] = [];
  let doc = { ...settingsDoc(), dataSource };
  const handler = (input: string, init?: RequestInit): Response => {
    const method = init?.method ?? 'GET';
    const url = new URL(input);
    const path = url.pathname.replace('/api/v1', '');
    const q = url.searchParams;
    calls.push(`${method} ${path}${url.search}`);
    if (path === '/live') return jsonResponse({ ...mockLive(), source: dataSource });
    if (path === '/frames') {
      const date = q.get('date');
      return jsonResponse(date ? mockFrames(date) : mockToday());
    }
    const detail = /^\/outages\/(\d+)$/.exec(path);
    if (detail) {
      const found = mockOutage(Number(detail[1]));
      return found ? jsonResponse(found) : jsonResponse({ title: 'Not found', status: 404 }, 404);
    }
    if (path === '/outages') return jsonResponse(mockOutageLog(q.get('from'), q.get('to')));
    if (path === '/energy/days') {
      const today = tehranDate(new Date());
      const view = mockEnergyDays(q.get('from') ?? addDays(today, -30), q.get('to') ?? today);
      return jsonResponse({
        monitoringStart: view.monitoringStart,
        peakPowerKw: view.peakPowerKw,
        days: view.days.map((d) => ({
          date: d.date,
          missing: d.missing,
          totals: d.missing
            ? null
            : {
                productionKwh: d.productionKwh,
                exportKwh: d.exportKwh,
                importKwh: d.importKwh,
                consumptionKwh: d.consumptionKwh,
                chargeKwh: d.chargeKwh,
                dischargeKwh: d.dischargeKwh,
                pv1Kwh: d.pv1Kwh,
                pv2Kwh: d.pv2Kwh,
                exportRatio: null,
                selfSufficiency: null,
              },
        })),
      });
    }
    if (path === '/energy/years') return jsonResponse({ years: mockEnergyYears() });
    const reading = /^\/readings\/([a-z-]+)$/.exec(path);
    if (reading) {
      const date = q.get('date') ?? tehranDate(new Date());
      return jsonResponse(mockReadings(reading[1] as ReadingMetric, date));
    }
    if (path === '/devices') return jsonResponse({ devices: mockDevices() });
    if (path === '/alarms' && method === 'GET') return jsonResponse({ alarms: mockAlarms() });
    if (path.startsWith('/alarms/') && method === 'POST') return new Response(null, { status: 204 });
    if (path === '/settings') {
      if (method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as SettingsWire['settings'];
        puts.push(body);
        doc = { ...doc, settings: body };
      }
      return jsonResponse(doc);
    }
    return jsonResponse({ title: 'Not found', status: 404 }, 404);
  };
  return { fetch: (url, init) => Promise.resolve(handler(url, init)), calls, puts };
}
