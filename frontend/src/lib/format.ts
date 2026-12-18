import { market } from './market';
import { TZ } from './dates';
import type { Lang } from '@/settings/types';

// Number, time and calendar formatting, ported from design/zenith-fa/shell.js.
// Persian = Persian digits + Jalali calendar; English = Western digits + Gregorian. Plant time zone.

export const locale = (lang: Lang) => (lang === 'fa' ? 'fa-IR' : 'en-US');

/** Message lookup for the few formats that need words ("2 h 30 min"). */
export type FmtKey =
  'common.toman' | 'fmt.dh' | 'fmt.dm' | 'fmt.dhOnly' | 'fmt.rng' | 'fmt.pct' | 'fmt.nextDayAt';
export type FmtT = (key: FmtKey, vars: Record<string, string>) => string;

const numberFormats = new Map<string, Intl.NumberFormat>();
function numberFormat(lang: Lang, digits: number): Intl.NumberFormat {
  const key = `${lang}:${digits}`;
  let f = numberFormats.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormats.set(key, f);
  }
  return f;
}

export function formatNumber(lang: Lang, n: number, digits = 0): string {
  return numberFormat(lang, digits).format(n);
}

const calendarName = (lang: Lang) => (lang === 'fa' ? 'fa-IR-u-ca-persian' : 'en-GB');
const dayFmt = (lang: Lang, opts: Intl.DateTimeFormatOptions, d: Date) =>
  new Intl.DateTimeFormat(calendarName(lang), { timeZone: TZ, ...opts }).format(d);

const partsFormats = new Map<Lang, Intl.DateTimeFormat>();

/** Y/M/D of a moment in the display calendar (Jalali for fa, Gregorian for en), plant time. */
export function calendarParts(lang: Lang, d: Date): { y: number; m: number; d: number } {
  let f = partsFormats.get(lang);
  if (!f) {
    f = new Intl.DateTimeFormat(lang === 'fa' ? 'en-u-ca-persian-nu-latn' : 'en-u-ca-gregory-nu-latn', {
      timeZone: TZ,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    partsFormats.set(lang, f);
  }
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(d)) if (p.type !== 'literal') o[p.type] = parseInt(p.value, 10);
  return { y: o.year ?? NaN, m: o.month ?? NaN, d: o.day ?? NaN };
}

export const weekStartDay = (lang: Lang): 0 | 1 | 6 => (lang === 'fa' ? 6 : 1); // Saturday in Iran, Monday in English

export interface Formatter {
  lang: Lang;
  number(n: number, digits?: number): string;
  percent(v: number, digits?: number): string;
  /** "16:30" / "۱۶:۳۰" from fractional hours. */
  clock(hours: number): string;
  range(fromHours: number, toHours: number): string;
  outageEnd(hours: number): string;
  outageRange(fromHours: number, toHours: number): string;
  /** "2 h 30 min" / "۲ ساعت و ۳۰ دقیقه" from fractional hours. */
  duration(hours: number): string;
  durationMinutes(minutes: number): string;
  /** Money rounded to thousands, grouped. */
  money(v: number): string;
  moneyShort(v: number): string;
  income(v: number): string;
  rate(v: number): string;
  currency: string;
  /** W → kW with fixed digits. */
  kw(watts: number, digits?: number): string;
  kwh(v: number, digits?: number): string;
  /** HH:mm of a moment, plant time. */
  time(d: Date): string;
  monthName(d: Date): string;
  /** Month for chart labels: the full name in Persian, the short name in English. */
  monthLabel(d: Date): string;
  weekday(d: Date): string;
  /** "Wed 20" / "چهارشنبه ۲۰" */
  dayShort(d: Date): string;
  monthYear(d: Date): string;
  fullDate(d: Date): string;
  compactDate(d: Date): string;
  weekRange(from: Date, to: Date): string;
  year(d: Date): string;
  /** "Wednesday 18 November" — weekday, day and month, no year. */
  longDate(d: Date): string;
  shortDate(d: Date): string;
}

export function createFormatter(lang: Lang, t: FmtT): Formatter {
  const nf = (n: number, d = 0) => formatNumber(lang, n, d);
  const two = (n: number) => nf(n).padStart(2, nf(0));
  const yearNum = (y: number) => new Intl.NumberFormat(locale(lang), { useGrouping: false }).format(y);
  const compactMonth = (d: Date) =>
    lang === 'fa'
      ? dayFmt(lang, { month: 'long' }, d)
      : new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short' }).format(d);

  const clock = (h: number) => {
    const m = Math.round(h * 60);
    return `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`;
  };
  const outageEnd = (h: number) => (h >= 24 ? t('fmt.nextDayAt', { time: clock(h) }) : clock(h));
  const durationMinutes = (minutes: number) => {
    const m = Math.max(0, Math.round(minutes));
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    if (hh > 0) return mm ? t('fmt.dh', { h: nf(hh), m: nf(mm) }) : t('fmt.dhOnly', { h: nf(hh) });
    return t('fmt.dm', { m: nf(mm) });
  };

  return {
    lang,
    number: nf,
    percent: (v, d = 0) => t('fmt.pct', { v: nf(d ? v : Math.round(v), d) }),
    clock,
    range: (a, b) => t('fmt.rng', { a: clock(a), b: clock(b) }),
    outageEnd,
    outageRange: (a, b) => t('fmt.rng', { a: clock(a), b: outageEnd(b) }),
    duration: (hours) => durationMinutes(hours * 60),
    durationMinutes,
    money: (v) => nf(Math.round(v / 1000) * 1000),
    currency: market.currency === 'IRT' ? t('common.toman', {}) : market.currency,
    income: (v) => nf(v, market.currency === 'IRT' ? 0 : 2),
    rate: (v) => nf(v, Number.isInteger(v) ? 0 : Math.abs(v * 100 - Math.round(v * 100)) < 1e-8 ? 2 : 4),
    moneyShort: (v) =>
      market.currency !== 'IRT' && Math.abs(v) < 10000
        ? nf(v, 2)
        : new Intl.NumberFormat(locale(lang), { notation: 'compact', maximumFractionDigits: 1 }).format(v),
    kw: (w, d = 2) => nf(w / 1000, d),
    kwh: (v, d = 1) => nf(v, d),
    time: (d) =>
      new Intl.DateTimeFormat(locale(lang), {
        timeZone: TZ,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(d),
    monthName: (d) => dayFmt(lang, { month: 'long' }, d),
    monthLabel: (d) => dayFmt(lang, { month: lang === 'fa' ? 'long' : 'short' }, d),
    weekday: (d) => dayFmt(lang, { weekday: 'long' }, d),
    // fa-IR's {weekday, day} adds an ordinal suffix, so build it by hand
    dayShort: (d) => `${dayFmt(lang, { weekday: 'short' }, d)} ${nf(calendarParts(lang, d).d)}`,
    // fa-IR orders "month + year" oddly ("۱۴۰۵ آبان"), so Persian is assembled by hand
    monthYear: (d) =>
      lang === 'fa'
        ? `${dayFmt(lang, { month: 'long' }, d)} ${yearNum(calendarParts(lang, d).y)}`
        : dayFmt(lang, { month: 'long', year: 'numeric' }, d),
    fullDate: (d) =>
      lang === 'fa'
        ? `${dayFmt(lang, { weekday: 'long' }, d)} ${nf(calendarParts(lang, d).d)} ${dayFmt(lang, { month: 'long' }, d)} ${yearNum(calendarParts(lang, d).y)}`
        : dayFmt(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, d),
    compactDate: (d) =>
      lang === 'fa'
        ? `${dayFmt(lang, { weekday: 'long' }, d)}، ${nf(calendarParts(lang, d).d)} ${dayFmt(lang, { month: 'long' }, d)} ${yearNum(calendarParts(lang, d).y)}`
        : `${dayFmt(lang, { weekday: 'short' }, d)}, ${nf(calendarParts(lang, d).d)} ${compactMonth(d)} ${yearNum(calendarParts(lang, d).y)}`,
    weekRange: (from, to) => {
      const a = calendarParts(lang, from);
      const b = calendarParts(lang, to);
      const start =
        a.y !== b.y
          ? `${nf(a.d)} ${compactMonth(from)} ${yearNum(a.y)}`
          : a.m !== b.m
            ? `${nf(a.d)} ${compactMonth(from)}`
            : nf(a.d);
      const end = `${nf(b.d)} ${compactMonth(to)} ${yearNum(b.y)}`;
      return lang === 'en' ? `${start} – ${end}` : t('fmt.rng', { a: start, b: end });
    },
    year: (d) => yearNum(calendarParts(lang, d).y),
    longDate: (d) =>
      lang === 'fa'
        ? `${dayFmt(lang, { weekday: 'long' }, d)} ${nf(calendarParts(lang, d).d)} ${dayFmt(lang, { month: 'long' }, d)}`
        : dayFmt(lang, { weekday: 'long', day: 'numeric', month: 'long' }, d),
    shortDate: (d) =>
      lang === 'fa'
        ? `${nf(calendarParts(lang, d).d)} ${dayFmt(lang, { month: 'long' }, d)}`
        : dayFmt(lang, { day: 'numeric', month: 'short' }, d),
  };
}
