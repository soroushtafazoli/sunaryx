import { addDays, diffDays, hourOfDay, isoAt, tehranDate, tehranHourNow } from './dates';

describe('dates (Asia/Tehran)', () => {
  it('takes the calendar day in Tehran, not UTC', () => {
    // 21:00 UTC on the 17th is 00:30 on the 18th in Tehran (+03:30)
    expect(tehranDate(new Date('2026-11-17T21:00:00Z'))).toBe('2026-11-18');
    expect(tehranDate(new Date('2026-11-17T20:00:00Z'))).toBe('2026-11-17');
  });

  it('reads the Tehran wall-clock hour', () => {
    expect(tehranHourNow(new Date('2026-11-18T08:00:00Z'))).toBeCloseTo(11.5, 5);
  });

  it('adds and diffs days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-11-01', '2026-11-18')).toBe(17);
    expect(diffDays('2026-11-18', '2026-11-01')).toBe(-17);
  });

  it('builds ISO timestamps with the plant offset and reads the hour back', () => {
    expect(isoAt('2026-11-18', 16.5)).toBe('2026-11-18T16:30:00+03:30');
    expect(isoAt('2026-11-18', 6.58)).toBe('2026-11-18T06:34:48+03:30');
    expect(hourOfDay('2026-11-18T16:30:00+03:30')).toBe(16.5);
    expect(hourOfDay('nonsense')).toBeNaN();
  });
});
