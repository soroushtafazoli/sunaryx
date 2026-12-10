import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutage } from '@/api/queries';
import type { EnergyYearDto, IsoDate, OutageRecord } from '@/api/types';
import { dayAnchor, diffDays, hourOfDay } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import { isHeavy, ranShort } from './model';
import type { OutageStats } from './model';

const SHOWN = 7;

function Spark({ id }: { id: number }) {
  const detail = useOutage(id);
  const inside = detail.data?.loadProfile.filter((f) => f.gridState === 'outage') ?? [];
  if (inside.length < 2) return <span className="sp-empty" aria-hidden="true" />;
  const load = inside.map((f) => f.loadW / 1000);
  const mx = Math.max(4, ...load);
  const n = load.length;
  const pts = load.map((v, i) => `${((i / (n - 1)) * 96).toFixed(1)} ${(30 - (v / mx) * 28).toFixed(1)}`);
  return (
    <svg className="sp" viewBox="0 0 96 30" preserveAspectRatio="none" aria-hidden="true">
      <path className="sp-a" d={`M 0 30 L ${pts.join(' L ')} L 96 30 Z`} />
      <path className="sp-l" d={`M ${pts.join(' L ')}`} />
    </svg>
  );
}

interface LogProps {
  outages: OutageRecord[];
  reservePct: number | null;
  today: IsoDate;
}

/** The outage history: when, how long, what powered the house, the lowest charge and the load curve. */
export function OutageLog({ outages, reservePct, today }: LogProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const [all, setAll] = useState(false);
  const shown = all ? outages : outages.slice(0, SHOWN);
  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="card-h" style={{ margin: '0 0 6px' }}>
        <h2>{t('battery.logTitle')}</h2>
        <span>{t('battery.logSub', { n: fmt.number(outages.length) })}</span>
      </div>
      {outages.length === 0 ? (
        <div className="ev-empty">{t('battery.none')}</div>
      ) : (
        <div className="olist">
          <div className="orow th">
            <span>{t('battery.thWhen')}</span>
            <span>{t('battery.thDur')}</span>
            <span>{t('battery.thSrc')}</span>
            <span>{t('battery.thMin')}</span>
            <span>{t('battery.thDrew')}</span>
          </div>
          {shown.map((o) => {
            const date = o.start.slice(0, 10);
            const ago = diffDays(date, today);
            const short = ranShort(o, reservePct);
            const heavy = isHeavy(o);
            const day =
              ago === 0
                ? t('common.today')
                : ago === 1
                  ? t('common.yesterday')
                  : fmt.longDate(dayAnchor(date));
            const s = hourOfDay(o.start);
            const e = o.end ? hourOfDay(o.end) : null;
            const total = o.batteryKwh + o.solarKwh;
            return (
              <div key={o.id} className={`orow${heavy ? ' heavy' : ''}`}>
                <div className="d">
                  <b>
                    {day}
                    {o.ongoing ? (
                      <span className="tag now">{t('battery.tNow')}</span>
                    ) : short ? (
                      <span className="tag short">{t('battery.tShort')}</span>
                    ) : heavy ? (
                      <span className="tag heavy">{t('battery.tHeavy')}</span>
                    ) : null}
                  </b>
                  <span className="num">{e === null ? `${fmt.clock(s)} →` : fmt.range(s, e)}</span>
                </div>
                <div className="du num">
                  <b>{o.durationMinutes === null ? '…' : fmt.durationMinutes(o.durationMinutes)}</b>
                </div>
                <div className="split">
                  <div className="stack" style={{ display: 'flex' }}>
                    <div style={{ flex: `${o.batteryKwh.toFixed(2)} 1 0`, background: 'var(--batt)' }} />
                    <div style={{ flex: `${o.solarKwh.toFixed(2)} 1 0`, background: 'var(--solar)' }} />
                  </div>
                  <span className="mut num">
                    {total > 0
                      ? t('battery.srcV', { b: fmt.number(o.batteryKwh, 1), s: fmt.number(o.solarKwh, 1) })
                      : '—'}
                  </span>
                </div>
                <div className="minb num">
                  {o.minSocPct === null ? (
                    <span className="mut">—</span>
                  ) : (
                    <>
                      <div className="bar">
                        <div
                          style={{
                            width: `${Math.round(o.minSocPct)}%`,
                            background: o.minSocPct < 35 ? 'var(--alert)' : 'var(--batt)',
                          }}
                        />
                      </div>
                      <span className="mut">{fmt.percent(o.minSocPct)}</span>
                    </>
                  )}
                </div>
                <div className="spc">
                  <Spark id={o.id} />
                  <span className="mut num" style={{ fontSize: 12 }}>
                    {t('battery.peakV', { v: fmt.kw(o.peakLoadW, 1) })}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {outages.length > SHOWN && (
        <button
          type="button"
          className="btn"
          style={{ alignSelf: 'flex-start', marginTop: 8 }}
          onClick={() => setAll(!all)}
        >
          {all ? t('battery.less') : t('battery.more', { n: fmt.number(outages.length) })}
        </button>
      )}
    </section>
  );
}

interface StatsProps {
  stats: OutageStats;
  typicalKw: number | null;
}

export function StatsCard({ stats: s, typicalKw }: StatsProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const cell = (k: string, v: React.ReactNode, sub: string) => (
    <div>
      <span className="k">{k}</span>
      <b className="num">{v}</b>
      <span className="s">{sub}</span>
    </div>
  );
  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card-h" style={{ margin: 0 }}>
        <h2>{t('battery.statTitle')}</h2>
        <span>{t('battery.last30')}</span>
      </div>
      <div className="stats">
        {cell(
          t('battery.sCount'),
          fmt.number(s.count),
          t('battery.sCountS', { d: fmt.durationMinutes(s.totalMinutes) }),
        )}
        {cell(
          t('battery.sAvg'),
          s.completedCount ? fmt.durationMinutes(s.totalMinutes / s.completedCount) : '—',
          s.completedCount ? t('battery.sAvgS', { d: fmt.durationMinutes(s.longestMinutes) }) : '',
        )}
        {cell(
          t('battery.sLoad'),
          <>
            {typicalKw === null ? '—' : fmt.number(typicalKw, 1)} <small>kW</small>
          </>,
          t('battery.sLoadS'),
        )}
        {cell(
          t('battery.sBatt'),
          <>
            {fmt.number(s.batteryKwh, 1)} <small>kWh</small>
          </>,
          t('battery.sBattS', { s: fmt.number(s.solarKwh, 1) }),
        )}
        {cell(
          t('battery.sMin'),
          s.lowest ? fmt.percent(s.lowest.pct) : '—',
          s.lowest ? t('battery.sMinS', { d: fmt.shortDate(dayAnchor(s.lowest.date)) }) : '',
        )}
        {cell(
          t('battery.sShort'),
          fmt.number(s.short),
          s.short ? t('battery.sShortS') : t('battery.sShortS0'),
        )}
      </div>
    </section>
  );
}

interface LifeProps {
  years: EnergyYearDto[] | undefined;
  capacityKwh: number | null;
  tempC: number | null;
}

/** Totals since monitoring started and an honest note: the API has no state-of-health value. */
export function LifeCard({ years, capacityKwh, tempC }: LifeProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const charged = years?.reduce((s, y) => s + y.totals.chargeKwh, 0) ?? null;
  const discharged = years?.reduce((s, y) => s + y.totals.dischargeKwh, 0) ?? null;
  const rows: [string, string][] = [
    ...(charged === null || discharged === null
      ? []
      : ([
          [t('battery.lCharged'), `${fmt.number(charged, 0)} kWh`],
          [t('battery.lDis'), `${fmt.number(discharged, 1)} kWh`],
        ] as [string, string][])),
    ...(tempC === null ? [] : ([[t('battery.lTemp'), `${fmt.number(tempC)}°C`]] as [string, string][])),
    [t('battery.lRated'), capacityKwh === null ? '—' : `${fmt.number(capacityKwh, 2)} kWh`],
  ];
  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2>{t('battery.lifeTitle')}</h2>
      <div className="kv num">
        {rows.map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <div className="honest">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.5" />
          <path d="M10 9 V14" />
          <path d="M10 6 V6.2" />
        </svg>
        <span>{t('battery.honest')}</span>
      </div>
    </section>
  );
}
