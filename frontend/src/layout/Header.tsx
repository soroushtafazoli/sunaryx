import { MarketControls } from './MarketControls';
import { Link, NavLink, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { USE_MOCKS } from '@/api/mode';
import { DEMO_SCENARIOS, useScenarioId } from '@/api/demoScenarios';
import { useLive } from '@/api/queries';
import { dayAnchor, isoAt } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import { uiStore, useUi } from '@/settings/store';
import type { Lang } from '@/settings/types';
import { ScenarioSelector } from './ScenarioSelector';

const NAV = [
  { to: '/', key: 'nav.live', end: true },
  { to: '/history', key: 'nav.history', end: false },
  { to: '/battery', key: 'nav.battery', end: false },
  { to: '/devices', key: 'nav.devices', end: false },
] as const;

const LANG_BUTTONS: readonly { lang: Lang; label: string }[] = [
  { lang: 'fa', label: 'فا' },
  { lang: 'en', label: 'EN' },
];

function Brand() {
  const { t } = useTranslation();
  return (
    <Link className="brand" to="/">
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
        <path d="M6 20 A9 9 0 0 1 24 20" />
        <path d="M2 20 H28" style={{ stroke: 'var(--ink)' }} />
        <path d="M15 4 V6.5" />
        <path d="M5 9 L6.8 10.8" />
        <path d="M25 9 L23.2 10.8" />
      </svg>
      <span>{t('brand')}</span>
    </Link>
  );
}

/** "Live · synced 2 min ago" — driven by the age of the latest snapshot. */
function SyncStatus() {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const { data, isPending, isError } = useLive();

  let state = 'live';
  let text: string;
  if (isError) {
    state = data ? 'stale' : 'offline';
    text = t(data ? 'common.cached' : 'sync.offline');
  } else if (data) {
    const ago = fmt.durationMinutes(Math.max(1, Math.round(data.ageSeconds / 60)));
    if (data.isStale) {
      state = 'stale';
      text = t('sync.stale', { ago });
    } else {
      text = data.ageSeconds < 60 ? t('sync.justNow') : t('sync.live', { ago });
    }
  } else {
    state = 'loading';
    text = isPending ? t('sync.loading') : '';
  }

  return (
    <div className="sync" data-state={state} role="status">
      <i />
      <span>
        {t('source.private')} · {text}
      </span>
    </div>
  );
}

export function DemoControls() {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const id = useScenarioId();
  const [params, setParams] = useSearchParams();
  const scenario = DEMO_SCENARIOS[id];
  return (
    <div className="demo-controls">
      <div className="sync" data-state="demo">
        <i aria-hidden="true" />
        <span>{t('source.demo')}</span>
      </div>
      <ScenarioSelector
        value={id}
        onChange={(next) => {
          const url = new URLSearchParams(params);
          url.set('scenario', next);
          setParams(url, { replace: true });
        }}
      />
      <time className="num" dateTime={isoAt(scenario.date, scenario.hour)}>
        {fmt.longDate(dayAnchor(scenario.date))} · {fmt.clock(scenario.hour)}
      </time>
      <MarketControls />
    </div>
  );
}

function LangSwitch() {
  const { t } = useTranslation();
  const lang = useUi((s) => s.lang);
  const [params, setParams] = useSearchParams();
  return (
    <div className="lang-seg" role="group" aria-label={t('language')}>
      {LANG_BUTTONS.map((b) => (
        <button
          key={b.lang}
          type="button"
          lang={b.lang}
          className={b.lang === lang ? 'on' : undefined}
          aria-pressed={b.lang === lang}
          onClick={() => {
            uiStore.setLang(b.lang);
            if (params.has('lang') && params.get('lang') !== b.lang) {
              const next = new URLSearchParams(params);
              next.set('lang', b.lang);
              setParams(next, { replace: true });
            }
          }}
        >
          {b.label}
        </button>
      ))}
    </div>
  );
}

/** The gear + plant name button that opens Settings. */
function PlantButton() {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const profile = useUi((s) => s.profile);
  const kwp = useLive().data?.plant.peakPowerKw;
  const label = t(profile === 'export-sale' ? 'plant.exportSale' : 'plant.selfConsumption', {
    kwp: kwp === undefined ? '—' : fmt.number(kwp, Number.isInteger(kwp) ? 0 : 1),
  });
  return (
    <NavLink
      to="/settings"
      className={({ isActive }) => (isActive ? 'btn on' : 'btn')}
      aria-label={`${t('settings')} · ${label}`}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="gear">
        <circle cx="10" cy="10" r="2.6" />
        <path d="M10 1.8 V4 M10 16 V18.2 M1.8 10 H4 M16 10 H18.2 M4.2 4.2 L5.8 5.8 M14.2 14.2 L15.8 15.8 M4.2 15.8 L5.8 14.2 M14.2 5.8 L15.8 4.2" />
        <circle cx="10" cy="10" r="5.6" />
      </svg>
      <span>{label}</span>
    </NavLink>
  );
}

export function Header() {
  const { t } = useTranslation();
  return (
    <header className="hdr">
      <Brand />
      <nav className="main" aria-label={t('nav.label')}>
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'on' : undefined)}
          >
            {t(item.key)}
          </NavLink>
        ))}
      </nav>
      <div className="hdr-end">
        {!USE_MOCKS && <SyncStatus />}
        <LangSwitch />
        <PlantButton />
      </div>
    </header>
  );
}
