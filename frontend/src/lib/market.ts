import { USE_MOCKS } from '@/api/mode';

// Synthetic sites with a fixed UTC offset throughout the demo history.
// Rates are independent example export tariffs, never exchange rates.
export const sampleRates = { IRT: 5500, USD: 0.12, EUR: 0.15 };
export type Currency = keyof typeof sampleRates;
export const sites = {
  isfahan: { zone: 'Asia/Tehran', minutes: 210, lat: 32.65, lon: 51.67, currency: 'IRT', hz: 50, volts: 230 },
  phoenix: {
    zone: 'America/Phoenix',
    minutes: -420,
    lat: 33.45,
    lon: -112.07,
    currency: 'USD',
    hz: 60,
    volts: 240,
  },
  reunion: {
    zone: 'Indian/Reunion',
    minutes: 240,
    lat: -20.88,
    lon: 55.45,
    currency: 'EUR',
    hz: 50,
    volts: 230,
  },
} as const;
export type Site = keyof typeof sites;

function read(key: string) {
  try {
    return sessionStorage.getItem('sunaryx-demo-' + key);
  } catch {
    return null;
  }
}
function remember(key: string, value: string) {
  try {
    sessionStorage.setItem('sunaryx-demo-' + key, value);
  } catch {
    /* URL selection works without storage. */
  }
}

export function resolveMarket(
  params: URLSearchParams,
  previousSite: string | null,
  previousCurrency: string | null,
) {
  const requested = params.get('site');
  const id = requested ?? previousSite;
  const site: Site = id && Object.hasOwn(sites, id) ? (id as Site) : 'phoenix';
  const code = params.get('currency') ?? (requested ? null : previousCurrency);
  const currency: Currency =
    code && Object.hasOwn(sampleRates, code) ? (code as Currency) : sites[site].currency;
  return { site, currency };
}
function loadMarket() {
  if (!USE_MOCKS) return { site: 'isfahan', currency: 'IRT' } as const;
  const selection = resolveMarket(new URLSearchParams(location.search), read('site'), read('currency'));
  remember('site', selection.site);
  remember('currency', selection.currency);
  return selection;
}
export const market = loadMarket();
export const plantSite = sites[market.site];
const rateKey = 'rate-' + market.site + '-' + market.currency;
export function demoRate() {
  const saved = USE_MOCKS ? Number(read(rateKey)) : 0;
  return saved >= 0.0001 && saved <= 999999 ? saved : sampleRates[market.currency];
}
export function rememberRate(rate: number) {
  if (USE_MOCKS) remember(rateKey, String(rate));
}
