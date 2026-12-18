import { useTranslation } from 'react-i18next';
import { USE_MOCKS } from '@/api/mode';
import { demoCalculationDefaults } from '@/api/mock/plant';
import type { LiveResponse, OutagesResponse, PlantProfile, SettingsDto, Theme } from '@/api/types';
import type { Coverage } from '@/features/battery/model';
import { Icon, CardIcon, type SymbolName } from '@/layout/icons';
import { useFormatter } from '@/lib/useFormatter';
import { DEMO_BACKUP_LIMIT_KW, DISCHARGE_EFFICIENCY } from '@/lib/batteryRuntime';
import { salesIncome } from '@/lib/sales';
import { uiStore, useUi } from '@/settings/store';
import { NumField, Segmented, Switch } from './fields';

export type Update = (change: (s: SettingsDto) => SettingsDto, message?: string) => void;

interface Props {
  s: SettingsDto;
  update: Update;
}

function Head({ title, desc, icon }: { title: string; desc: string; icon: SymbolName }) {
  return (
    <div className="card-h">
      <CardIcon name={icon} />
      <div>
        <h2>{title}</h2>
        <p>{desc}</p>
      </div>
    </div>
  );
}

const PROFILES: readonly PlantProfile[] = ['export-sale', 'self-consumption'];

export function PlantCard({
  s,
  update,
  live,
  typicalLoad,
}: Props & { live: LiveResponse | undefined; typicalLoad: OutagesResponse['typicalLoad'] | undefined }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const profile = useUi((x) => x.profile);
  const kwp = live?.plant.peakPowerKw;
  const cap = live?.plant.batteryCapacityKwh;
  return (
    <section className="card set rise" id="plant">
      <Head
        icon="panel"
        title={t('settingsPage.plT')}
        desc={t(USE_MOCKS ? 'settingsPage.demoEstimatesOnly' : 'settingsPage.plD')}
      />
      {!USE_MOCKS && (
        <div className="fld">
          <span className="lbl">{t('settingsPage.plProfile')}</span>
          <div className="prof-seg" role="radiogroup" aria-label={t('settingsPage.plProfile')}>
            {PROFILES.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={p === profile}
                onClick={() => uiStore.setProfile(p)}
              >
                <b>{t(p === 'export-sale' ? 'settingsPage.profExport' : 'settingsPage.profSelf')}</b>
                <span>{t(p === 'export-sale' ? 'settingsPage.profExportD' : 'settingsPage.profSelfD')}</span>
              </button>
            ))}
          </div>
          <span className="hint">{t('settingsPage.profHint')}</span>
        </div>
      )}
      <dl className="set-specs">
        {USE_MOCKS && (
          <div className="spec-wide">
            <dt>{t('settingsPage.plProfile')}</dt>
            <dd>{t('settingsPage.profExport')}</dd>
          </div>
        )}
        <div>
          <dt>{t('settingsPage.plArray')}</dt>
          <dd className="num">
            {kwp === undefined ? '—' : `${fmt.number(kwp, Number.isInteger(kwp) ? 0 : 1)} kWp`}
          </dd>
        </div>
        <div>
          <dt>{t('settingsPage.plBatt')}</dt>
          <dd className="num">{cap == null ? '—' : `${fmt.number(cap, 2)} kWh`}</dd>
        </div>
        {USE_MOCKS && (
          <div>
            <dt>{t('settingsPage.plBackupLimit')}</dt>
            <dd className="num">{fmt.number(DEMO_BACKUP_LIMIT_KW)} kW</dd>
          </div>
        )}
        <div>
          <dt>{t('settingsPage.plEfficiency')}</dt>
          <dd className="num">{fmt.percent(DISCHARGE_EFFICIENCY * 100)}</dd>
        </div>
      </dl>
      <h3 className="set-subhead">{t('settingsPage.calculationPreferences')}</h3>
      <div className="row2">
        <div className="fld">
          <label className="lbl" htmlFor="reserve">
            {t('settingsPage.plRes')}
          </label>
          <NumField
            id="reserve"
            value={s.reserveSocPct}
            min={USE_MOCKS ? 20 : 10}
            max={60}
            step={5}
            suffix="%"
            onCommit={(v) => update((x) => ({ ...x, reserveSocPct: Math.round(v) }))}
          />
          <span className="hint">{t('settingsPage.plResH')}</span>
        </div>
        <div className="fld">
          <span className="lbl">{t('settingsPage.plLoad')}</span>
          <Segmented
            value={s.outageLoad.auto ? 'auto' : 'manual'}
            label={t('settingsPage.plLoad')}
            options={[
              { value: 'auto', label: t('settingsPage.auto') },
              { value: 'manual', label: t('settingsPage.manual') },
            ]}
            onChange={(m) => update((x) => ({ ...x, outageLoad: { ...x.outageLoad, auto: m === 'auto' } }))}
          />
          {!s.outageLoad.auto && (
            <>
              <label className="sr-only" htmlFor="manual-load">
                {t('settingsPage.plLoad')}
              </label>
              <NumField
                id="manual-load"
                value={Math.round(s.outageLoad.kw * 10) / 10}
                min={0.2}
                max={5}
                step={0.1}
                mode="decimal"
                suffix="kW"
                onCommit={(v) => update((x) => ({ ...x, outageLoad: { ...x.outageLoad, kw: v } }))}
              />
            </>
          )}
          <span className="hint">
            {!s.outageLoad.auto
              ? t('settingsPage.loadManual')
              : typicalLoad
                ? t(
                    typicalLoad.source === 'learned' ? 'settingsPage.loadAuto' : 'settingsPage.loadFallback',
                    {
                      v: fmt.number(typicalLoad.loadW / 1000, 2),
                    },
                  )
                : t('settingsPage.loadUnavailable')}
          </span>
        </div>
      </div>
    </section>
  );
}

interface TariffProps extends Props {
  soldToday: number | null;
  soldMonth: number | null;
}

export function TariffCard({ s, update, soldToday, soldMonth }: TariffProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const currency = s.tariffCurrency === 'IRT' ? t('common.toman') : s.tariffCurrency;
  return (
    <section className="card set rise" id="tariff" style={{ animationDelay: '.04s' }}>
      <Head icon="sales" title={t('settingsPage.taT')} desc={t('settingsPage.taD')} />
      <div className="fld">
        <label className="lbl" htmlFor="tariffV">
          {t('settingsPage.taRate')}
        </label>
        <NumField
          id="tariffV"
          value={s.tariffPerKwh}
          min={s.tariffCurrency === 'IRT' ? 1 : 0.0001}
          max={999999}
          step={s.tariffCurrency === 'IRT' ? 100 : 0.0001}
          mode={s.tariffCurrency === 'IRT' ? 'numeric' : 'decimal'}
          suffix={`${currency} / kWh`}
          onCommit={(v) => update((x) => ({ ...x, tariffPerKwh: v, tariffConfirmed: false }))}
        />
        <span className="hint">
          {t(
            s.tariffConfirmed
              ? 'settingsPage.rateConfirmed'
              : USE_MOCKS && s.tariffPerKwh === demoCalculationDefaults().tariffPerKwh
                ? 'settingsPage.rateSample'
                : 'settingsPage.rateUnconfirmed',
          )}
        </span>
      </div>
      <Switch
        borderless
        title={t('settingsPage.taOk')}
        detail={t('settingsPage.taOkD')}
        checked={s.tariffConfirmed}
        onChange={(v) => update((x) => ({ ...x, tariffConfirmed: v }))}
      />
      <dl className="set-specs sales-preview">
        {(
          [
            [t('settingsPage.incomeToday'), soldToday],
            [t('settingsPage.incomeMonth'), soldMonth],
          ] as const
        ).map(([label, total]) => {
          const income = salesIncome(total, s.tariffPerKwh);
          return (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="num">{income === null ? '—' : `${fmt.income(income)} ${currency}`}</dd>
            </div>
          );
        })}
      </dl>
      <p className="hint">{t('settingsPage.incomeBasis')}</p>
    </section>
  );
}

const DURATIONS = [1, 1.5, 2, 2.5, 3];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

export function OutageCard({ s, update, cover }: Props & { cover: Coverage }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const sch = s.outageSchedule;
  const durations = DURATIONS.includes(sch.durationHours)
    ? DURATIONS
    : [...DURATIONS, sch.durationHours].sort((a, b) => a - b);
  const start = Math.round(sch.startHour * 60) % 1440;
  const part = (value: number) => fmt.number(value).padStart(2, fmt.number(0));
  const changeTime = (hour: number | null, minute: number | null) =>
    update((x) => {
      const previous = Math.round(x.outageSchedule.startHour * 60) % 1440;
      return {
        ...x,
        outageSchedule: {
          ...x.outageSchedule,
          startHour: (hour ?? Math.floor(previous / 60)) + (minute ?? previous % 60) / 60,
        },
      };
    });
  const status =
    cover.kind === 'off'
      ? t('settingsPage.ouPrevOff')
      : cover.kind === 'limited'
        ? t('battery.limitExceeded')
        : t(`settingsPage.readiness.${cover.kind}`);
  return (
    <section className="card set rise" id="outage" style={{ animationDelay: '.08s' }}>
      <Head icon="schedule" title={t('settingsPage.ouT')} desc={t('settingsPage.ouD')} />
      <Switch
        borderless
        title={t('settingsPage.ouOn')}
        detail={t('settingsPage.ouOnD')}
        checked={sch.enabled}
        onChange={(v) => update((x) => ({ ...x, outageSchedule: { ...x.outageSchedule, enabled: v } }))}
      />
      <div className="sched-row">
        <fieldset className="start-time" disabled={!sch.enabled}>
          <legend>{t('settingsPage.ouFrom')}</legend>
          <div dir="ltr">
            <select
              aria-label={t('settingsPage.startHour')}
              value={Math.floor(start / 60)}
              onChange={(e) => changeTime(Number(e.target.value), null)}
            >
              {HOURS.map((hour) => (
                <option key={hour} value={hour}>
                  {part(hour)}
                </option>
              ))}
            </select>
            <span aria-hidden="true">:</span>
            <select
              aria-label={t('settingsPage.startMinute')}
              value={start % 60}
              onChange={(e) => changeTime(null, Number(e.target.value))}
            >
              {MINUTES.map((minute) => (
                <option key={minute} value={minute}>
                  {part(minute)}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
        <label htmlFor="outage-duration">
          <span>{t('settingsPage.ouDur')}</span>
          <select
            id="outage-duration"
            aria-label={t('settingsPage.ouDur')}
            disabled={!sch.enabled}
            value={String(sch.durationHours)}
            onChange={(e) => {
              const durationHours = Number(e.currentTarget.value);
              update((x) => ({
                ...x,
                outageSchedule: { ...x.outageSchedule, durationHours },
              }));
            }}
          >
            {durations.map((d) => (
              <option key={d} value={String(d)}>
                {fmt.duration(d)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="next setup-readiness">
        {cover.kind !== 'off' && (
          <>
            <b>
              {t(cover.when === 'today' ? 'common.today' : 'common.tomorrow')} ·{' '}
              {fmt.outageRange(cover.sched.s, cover.sched.e)}
            </b>
            <dl className="set-specs">
              <div>
                <dt>{t('settingsPage.energyRequired')}</dt>
                <dd className="num">{cover.need === null ? '—' : `${fmt.number(cover.need, 1)} kWh`}</dd>
              </div>
              <div>
                <dt>{t('settingsPage.energyUsable')}</dt>
                <dd className="num">{cover.have === null ? '—' : `${fmt.number(cover.have, 1)} kWh`}</dd>
              </div>
            </dl>
          </>
        )}
        <div className="next-b">
          <span
            className={`ok-dot${cover.kind === 'off' || cover.kind === 'unknown' ? ' unk' : cover.kind === 'short' || cover.kind === 'limited' ? ' warn' : ''}`}
          />
          <span>{status}</span>
        </div>
      </div>
    </section>
  );
}

const THEMES: readonly Theme[] = ['auto', 'light', 'dark'];

export function DisplayCard({ update }: { update: Update }) {
  const { t } = useTranslation();
  const lang = useUi((x) => x.lang);
  const theme = useUi((x) => x.theme);
  return (
    <section className="card set rise" style={{ animationDelay: '.12s' }}>
      <Head icon="display" title={t('settingsPage.diT')} desc={t('settingsPage.diD')} />
      <div className="fld">
        <span className="lbl">{t('settingsPage.diLang')}</span>
        <Segmented
          value={lang}
          label={t('settingsPage.diLang')}
          options={[
            { value: 'fa', label: 'فارسی', lang: 'fa' },
            { value: 'en', label: 'English', lang: 'en' },
          ]}
          onChange={(l) => uiStore.setLang(l)}
        />
        <span className="hint">{t('settingsPage.diLangH')}</span>
      </div>
      <div className="fld">
        <span className="lbl">{t('settingsPage.diTheme')}</span>
        <div className="theme-choices" role="group" aria-label={t('settingsPage.diTheme')}>
          {THEMES.map((th) => (
            <button
              type="button"
              key={th}
              data-theme={th}
              aria-pressed={theme === th}
              onClick={() => {
                uiStore.setTheme(th);
                if (!USE_MOCKS) update((x) => ({ ...x, theme: th }));
              }}
            >
              <span className="theme-preview" aria-hidden="true">
                <i />
                <i />
              </span>
              {t(`settingsPage.th${th[0]!.toUpperCase()}${th.slice(1)}` as 'settingsPage.thAuto')}
            </button>
          ))}
        </div>
        <span className="hint">{t('settingsPage.diThemeH')}</span>
      </div>
    </section>
  );
}

const ALERTS = [
  ['outage', 'aOutage'],
  ['heavyLoad', 'aHeavy'],
  ['preOutage', 'aPre'],
  ['strings', 'aStrings'],
  ['offline', 'aOffline'],
  ['inverter', 'aInverter'],
  ['daily', 'aDaily'],
] as const;

export function TelegramCard({ s, update }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const tg = s.telegram;
  const q = tg.quietHours;
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <section className="card set rise" id="telegram" style={{ animationDelay: '.16s' }}>
      <Head icon="alert" title={t('settingsPage.tgT')} desc={t('settingsPage.tgD')} />
      <div className="tg-state">
        <div>
          <span className="ic" style={tg.linked ? undefined : { background: 'var(--muted)' }}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21.5 3.5 2.8 10.7c-1 .4-1 1.8.1 2.1l4.7 1.5 1.8 5.6c.3.9 1.4 1.1 2 .4l2.6-2.7 4.8 3.5c.8.6 1.9.1 2.1-.8l3-15.1c.2-1.1-.9-1.9-1.9-1.5zM9.6 14.2l8.4-7.4-6.6 8.6-.3 3.3-1.5-4.5z" />
            </svg>
          </span>
          <div>
            <b>{t(tg.linked ? 'settingsPage.tgOn' : 'settingsPage.tgOff')}</b>
            <span>{t(tg.linked ? 'settingsPage.tgOnD' : 'settingsPage.tgOffD')}</span>
          </div>
        </div>
      </div>
      <div className="fld">
        <span className="lbl">{t('settingsPage.tgWhat')}</span>
        <div className="tg-list">
          {ALERTS.map(([k, label]) => (
            <Switch
              key={k}
              title={t(`settingsPage.${label}` as 'settingsPage.aOutage')}
              detail={t(`settingsPage.${label}D` as 'settingsPage.aOutageD')}
              checked={tg.alerts[k]}
              onChange={(v) =>
                update((x) => ({
                  ...x,
                  telegram: { ...x.telegram, alerts: { ...x.telegram.alerts, [k]: v } },
                }))
              }
            />
          ))}
        </div>
      </div>
      <div className="fld">
        <Switch
          borderless
          title={t('settingsPage.tgQuiet')}
          detail={t('settingsPage.tgQuietD')}
          checked={q.enabled}
          onChange={(v) =>
            update((x) => ({
              ...x,
              telegram: { ...x.telegram, quietHours: { ...x.telegram.quietHours, enabled: v } },
            }))
          }
        />
        <div className={`sched-row${q.enabled ? '' : ' off'}`}>
          {(['startHour', 'endHour'] as const).map((key) => (
            <label key={key}>
              <span>{t(key === 'startHour' ? 'settingsPage.tgQFrom' : 'settingsPage.tgQTo')}</span>
              <select
                value={String(Math.round(q[key]))}
                onChange={(e) => {
                  const hour = Number(e.currentTarget.value);
                  update((x) => ({
                    ...x,
                    telegram: {
                      ...x.telegram,
                      quietHours: { ...x.telegram.quietHours, [key]: hour },
                    },
                  }));
                }}
              >
                {hours.map((h) => (
                  <option key={h} value={String(h)}>
                    {fmt.clock(h)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

const SOURCES = [
  { id: 'solarman-cloud', name: 'dsCloud', desc: 'dsCloudD', live: true },
  { id: 'v5', name: 'dsV5', desc: 'dsV5D', live: false },
  { id: 'esp32', name: 'dsEsp', desc: 'dsEspD', live: false },
  { id: 'simulator', name: 'dsSim', desc: 'dsSimD', live: true },
] as const;

export function DemoEnvironmentCard({ onReset }: { onReset(): void }) {
  const { t } = useTranslation();
  return (
    <section className="card set rise demo-environment" id="source">
      <Head icon="source" title={t('settingsPage.demoTitle')} desc={t('settingsPage.demoSource')} />
      <dl className="demo-details">
        <div>
          <dt>{t('settingsPage.demoSession')}</dt>
          <dd>{t('settingsPage.demoSessionDetail')}</dd>
        </div>
        <div>
          <dt>{t('settingsPage.demoPreferences')}</dt>
          <dd>{t('settingsPage.demoPreferencesDetail')}</dd>
        </div>
      </dl>
      <div className="demo-reset">
        <p className="hint">{t('settingsPage.resetHint')}</p>
        <button type="button" className="btn" onClick={onReset}>
          {t('settingsPage.resetDemo')}
        </button>
      </div>
    </section>
  );
}

/** The data source is set on the server (configuration), so this is a read-only picture of it. */
export function SourceCard({ s }: { s: SettingsDto }) {
  const { t } = useTranslation();
  return (
    <section className="card set rise" id="source" style={{ animationDelay: '.2s' }}>
      <Head icon="source" title={t('settingsPage.dsT')} desc={t('settingsPage.dsD')} />
      <div className="src-list" role="radiogroup" aria-label={t('settingsPage.dsT')}>
        {SOURCES.map((src) => {
          const on = s.dataSource === src.id;
          return (
            <label key={src.id} className={`src${src.live ? '' : ' dis'}`}>
              <input type="radio" name="src" checked={on} readOnly disabled />
              <div>
                <b>{t(`settingsPage.${src.name}` as 'settingsPage.dsCloud')}</b>
                <span>{t(`settingsPage.${src.desc}` as 'settingsPage.dsCloudD')}</span>
              </div>
              {on ? (
                <span className="chip">
                  <Icon name="ok" />
                  {t('settingsPage.cOn')}
                </span>
              ) : !src.live ? (
                <span className="chip idle">{t('settingsPage.later')}</span>
              ) : null}
            </label>
          );
        })}
      </div>
      <div className="honest">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="4" y="9" width="12" height="8" rx="2" />
          <path d="M7 9 V6.5 a3 3 0 0 1 6 0 V9" />
        </svg>
        <span>{t('settingsPage.dsSec')}</span>
      </div>
    </section>
  );
}
