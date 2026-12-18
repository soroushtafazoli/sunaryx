import { resolveMarket, sites } from './market';

describe('demo site and currency', () => {
  it('starts in Phoenix regardless of language and keeps explicit currency overrides', () => {
    expect(resolveMarket(new URLSearchParams('lang=fa'), null, null)).toEqual({
      site: 'phoenix',
      currency: 'USD',
    });
    expect(resolveMarket(new URLSearchParams('site=reunion&currency=IRT&lang=en'), null, null)).toEqual({
      site: 'reunion',
      currency: 'IRT',
    });
    expect(resolveMarket(new URLSearchParams('lang=fa'), 'isfahan', 'EUR')).toEqual({
      site: 'isfahan',
      currency: 'EUR',
    });
  });
  it('uses the new site default and rejects unknown values', () => {
    expect(resolveMarket(new URLSearchParams('site=reunion'), 'isfahan', 'IRT')).toEqual({
      site: 'reunion',
      currency: 'EUR',
    });
    expect(resolveMarket(new URLSearchParams('site=constructor&currency=invalid'), null, null)).toEqual({
      site: 'phoenix',
      currency: 'USD',
    });
  });
  it.each(Object.values(sites))('keeps fixed wall times consistent with $zone', ({ zone, minutes }) => {
    for (const date of ['2026-01-15', '2026-07-15', '2026-11-18']) {
      const noon = Date.parse(date + 'T12:00:00Z') - minutes * 60000;
      expect(
        new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(noon),
      ).toBe('12:00');
    }
  });
});
