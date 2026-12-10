import type { ScenarioId } from '@/api/demoScenarios';
import { dayAnchor, hourOfDay } from '@/lib/dates';
import { calendarParts } from '@/lib/format';
import type { DayRow } from './model';

const two = (n: number) => String(n).padStart(2, '0');

/** Byte-order mark: makes Excel read the file as UTF-8 (Persian dates stay intact). */
const BOM = String.fromCharCode(0xfeff);
const EOL = String.fromCharCode(10);

const clock = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** "1405-08-27" */
const jalaliDate = (iso: string) => {
  const c = calendarParts('fa', dayAnchor(iso));
  return `${c.y}-${two(c.m)}-${two(c.d)}`;
};

export const CSV_HEADER = [
  'date',
  'date_jalali',
  'produced_kwh',
  'sold_kwh',
  'bought_kwh',
  'battery_charged_kwh',
  'battery_discharged_kwh',
  'house_kwh',
  'outage_start',
  'outage_end',
  'outage_battery_kwh',
  'data',
] as const;

/** The period's days as CSV (Latin digits in both languages, Gregorian + Jalali dates, UTF-8 BOM for Excel). */
export function toCsv(rows: DayRow[], scenario?: ScenarioId): string {
  const f = (v: number) => v.toFixed(2);
  const lines = [(scenario ? [...CSV_HEADER, 'data_source', 'demo_scenario'] : CSV_HEADER).join(',')];
  for (const r of rows) {
    if (r.status === 'future' || r.status === 'before') continue;
    const has = r.status === 'data';
    const o = r.outages.find((event) => event.start.slice(0, 10) === r.date);
    lines.push(
      [
        r.date,
        jalaliDate(r.date),
        has ? f(r.prod) : '',
        r.sold === null ? '' : f(r.sold),
        has ? f(r.imp) : '',
        has ? f(r.chg) : '',
        has ? f(r.dis) : '',
        has ? f(r.use) : '',
        o ? clock(hourOfDay(o.start)) : '',
        o?.end ? clock(hourOfDay(o.end)) : '',
        o ? f(o.batteryKwh) : '',
        r.status === 'missing' ? 'missing' : r.today ? 'partial' : 'ok',
        ...(scenario ? ['synthetic', scenario] : []),
      ].join(','),
    );
  }
  return BOM + lines.join(EOL);
}

/** Saves text as a file through a temporary link (the browser's download). */
export function downloadText(name: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
