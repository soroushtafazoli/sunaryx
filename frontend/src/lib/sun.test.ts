import { clearSky, sunTimes } from './sun';

describe('sunTimes', () => {
  it('matches the Isfahan reference day (mid-November: ~06:35 / ~17:01)', () => {
    const s = sunTimes('2026-11-18');
    expect(Math.abs(s.sunrise - 6.58)).toBeLessThan(0.15);
    expect(Math.abs(s.sunset - 17.02)).toBeLessThan(0.15);
  });

  it('has a longer day in summer', () => {
    const w = sunTimes('2026-12-21');
    const s = sunTimes('2026-06-21');
    expect(s.sunset - s.sunrise).toBeGreaterThan(w.sunset - w.sunrise + 3);
  });
});

describe('clearSky', () => {
  const sun = sunTimes('2026-11-18');

  it('is zero at night and peaks near solar noon, clipped for the export plant', () => {
    const c = clearSky(5, sun, 'export-sale');
    expect(c.at(2)).toBe(0);
    expect(c.at(12)).toBeGreaterThan(4);
    expect(c.at(12)).toBeLessThanOrEqual(4.6 + 1e-9);
    expect(c.sunAt(12)).toBeGreaterThan(c.at(12) - 1e-9);
  });
});
