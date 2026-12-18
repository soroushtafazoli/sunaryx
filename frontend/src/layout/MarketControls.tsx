import { useTranslation } from 'react-i18next';
import { market, plantSite, sampleRates, sites, type Site } from '@/lib/market';
import { plantOffset } from '@/lib/dates';
import { Link } from 'react-router-dom';

// Reload the demo so clocks, caches and synthetic data all use the same site.
function switchMarket(site: Site, currency: string) {
  const url = new URL(location.href);
  url.searchParams.set('site', site);
  url.searchParams.set('currency', currency);
  location.assign(url);
}

export function MarketControls() {
  const { t } = useTranslation();
  return (
    <div className="market-controls">
      <select
        aria-label={t('source.location')}
        value={market.site}
        onChange={(event) => {
          const site = event.target.value as Site;
          switchMarket(site, sites[site].currency);
        }}
      >
        {(Object.keys(sites) as Site[]).map((id) => (
          <option key={id} value={id}>
            {t(`source.sites.${id}`)}
          </option>
        ))}
      </select>
      <span dir="ltr" title={plantSite.zone}>
        UTC{plantOffset}
      </span>
      <select
        aria-label={t('source.currency')}
        value={market.currency}
        onChange={(event) => switchMarket(market.site, event.target.value)}
      >
        {Object.keys(sampleRates).map((code) => (
          <option key={code} value={code}>
            {code === 'IRT' ? t('common.toman') : code}
          </option>
        ))}
      </select>
      <Link to="/settings#tariff">{t('source.rate')}</Link>
    </div>
  );
}
