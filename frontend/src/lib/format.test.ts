import i18n from '@/i18n';
import { calendarParts, createFormatter, weekStartDay } from './format';
import type { FmtKey } from './format';
import type { Lang } from '@/settings/types';
import { dayAnchor } from './dates';

const make = (lang: Lang) =>
  createFormatter(lang, (key: FmtKey, vars) => i18n.getFixedT(lang)(key, vars as never) as unknown as string);

const DAY = new Date('2026-11-18T08:00:00Z'); // 11:30 in Tehran, 27 Aban 1405

describe('formatter — Persian', () => {
  const f = make('fa');
  it('uses Persian digits and separators', () => {
    expect(f.number(1234.5, 1)).toBe('۱٬۲۳۴٫۵');
    expect(f.percent(96.4)).toBe('۹۶٪');
    expect(f.clock(16.5)).toBe('۱۶:۳۰');
    expect(f.clock(7)).toBe('۰۷:۰۰');
  });
  it('formats durations and ranges in words', () => {
    expect(f.duration(2.5)).toBe('۲ ساعت و ۳۰ دقیقه');
    expect(f.duration(2)).toBe('۲ ساعت');
    expect(f.duration(0.25)).toBe('۱۵ دقیقه');
    expect(f.range(16.5, 18.5)).toBe('۱۶:۳۰ تا ۱۸:۳۰');
  });
  it('rounds money to thousands and converts W to kW', () => {
    expect(f.money(72049)).toBe('۷۲٬۰۰۰');
    expect(f.kw(4150)).toBe('۴٫۱۵');
  });
  it('shows Jalali dates', () => {
    expect(calendarParts('fa', DAY)).toEqual({ y: 1405, m: 8, d: 27 });
    expect(f.monthYear(DAY)).toBe('آبان ۱۴۰۵');
    expect(f.fullDate(DAY)).toBe('چهارشنبه ۲۷ آبان ۱۴۰۵');
    expect(f.time(DAY)).toBe('۱۱:۳۰');
  });
});

describe('formatter — English', () => {
  const f = make('en');
  it('uses Western digits', () => {
    expect(f.number(1234.5, 1)).toBe('1,234.5');
    expect(f.percent(96.4)).toBe('96%');
    expect(f.clock(16.5)).toBe('16:30');
  });
  it('formats durations and ranges', () => {
    expect(f.duration(2.5)).toBe('2 h 30 min');
    expect(f.duration(0.25)).toBe('15 min');
    expect(f.range(16.5, 18.5)).toBe('16:30–18:30');
  });
  it('shows Gregorian dates', () => {
    expect(calendarParts('en', DAY)).toEqual({ y: 2026, m: 11, d: 18 });
    expect(f.monthYear(DAY)).toBe('November 2026');
    expect(f.fullDate(DAY)).toMatch(/^Wednesday,? 18 November 2026$/); // comma depends on the ICU version
    expect(f.time(DAY)).toBe('11:30');
  });
});

describe('week start', () => {
  it('is Saturday in Iran and Monday in English', () => {
    expect(weekStartDay('fa')).toBe(6);
    expect(weekStartDay('en')).toBe(1);
  });

  it('uses compact headers and includes both years when the display calendar changes year', () => {
    const en = make('en');
    const fa = make('fa');
    expect(en.compactDate(dayAnchor('2026-10-01'))).toMatch(/^Thu,? 1 Oct 2026$/);
    expect(en.weekRange(dayAnchor('2026-09-28'), dayAnchor('2026-10-04'))).toEqual('28 Sep – 4 Oct 2026');
    expect(en.weekRange(dayAnchor('2025-12-29'), dayAnchor('2026-01-04'))).toEqual(
      '29 Dec 2025 – 4 Jan 2026',
    );
    expect(fa.weekRange(dayAnchor('2026-03-19'), dayAnchor('2026-03-22'))).toMatch(/۱۴۰۴ تا .*۱۴۰۵/);
  });
});
