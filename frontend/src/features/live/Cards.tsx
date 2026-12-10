import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { OutageRecord } from '@/api/types';
import { dayAnchor, hourOfDay, diffDays, isoAt } from '@/lib/dates';
import { outageHours } from '@/features/history/metrics';
import { salesIncome } from '@/lib/sales';
import { useFormatter } from '@/lib/useFormatter';
import type { Formatter } from '@/lib/format';
import { Approx } from './Approx';
import { nextOutage, outageRows, peakOf, readiness, stringGapPct } from './derive';
import type { DeriveCtx } from './derive';
import type { LiveView } from './useLiveView';

const money = (fmt: Formatter, v: number) => fmt.number(Math.round(v / 100) * 100);
const CO2_KG_PER_KWH = 0.45;

interface CardProps {
  view: LiveView;
  ctx: DeriveCtx;
  inOut: boolean;
}

/** Export-sale: the four stat cards beside the flow (income, backup readiness, grid exchange, strings). */
export function ExportCards({ view, ctx, inOut }: CardProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const { now, m } = ctx;
  const soc = now.soc;
  const income = salesIncome(now.eExp, view.tariff);
  const rd = readiness(ctx, inOut);

  const readyNote = rd.exceedsLimit
    ? t('battery.limitExceeded')
    : rd.hours === null || rd.loadKw === null
      ? t('battery.runtimeUnknown')
      : t('battery.runtimeAt', { d: fmt.duration(rd.hours), l: fmt.number(rd.loadKw, 2) });

  const sMax = m.KWP / 2;
  const sd = stringGapPct(now);
  const strings: [string, number | null, number][] = [
    ['1', now.pv1, now.ePv1 ?? 0],
    ['2', now.pv2, now.ePv2 ?? 0],
  ];
  const hasStrings = now.pv1 !== null || now.ePv1 !== null;

  return (
    <div className="mini">
      <section className="card stat rise" style={{ animationDelay: '.12s' }}>
        <div className="k">
          <span>{t('live.export.income')}</span> <Approx confirmed={view.tariffConfirmed} />
        </div>
        <div className="big num money">
          <span>{income === null ? '—' : money(fmt, income)}</span>
          <small>{t('common.toman')}</small>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {view.monthSoldBefore !== null && view.tariff !== null && (
            <div className="k strong">
              {t('live.export.incMonth', {
                m: fmt.monthName(dayAnchor(view.today)),
                v: fmt.moneyShort((view.monthSoldBefore + now.eExp) * view.tariff),
              })}
            </div>
          )}
          <div className="k">
            {t('live.export.tariffLine', { v: view.tariff === null ? '—' : fmt.number(view.tariff) })}
          </div>
        </div>
      </section>

      <section className="card stat rise" style={{ animationDelay: '.16s' }}>
        <div className="k">
          {t('live.export.ready', { cap: m.CAP === null ? '—' : fmt.number(m.CAP, 1) })}
        </div>
        <div className="big num">
          <span>{soc === null ? '—' : fmt.number(Math.round(soc * 100))}</span>
          <small>{fmt.lang === 'fa' ? '٪' : '%'}</small>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="bar reserve">
            <div style={{ width: `${((soc ?? 0) * 100).toFixed(1)}%`, background: 'var(--batt)' }} />
            {m.RES !== null && <i style={{ insetInlineStart: `${m.RES * 100}%` }} />}
          </div>
          <div className="k">{readyNote}</div>
          <div className="k">{t(m.simulated ? 'battery.assumeDemo' : 'battery.assumePrivate')}</div>
        </div>
      </section>

      <section className="card stat rise" style={{ animationDelay: '.2s' }}>
        <div className="k">{t('live.gridToday')}</div>
        <div className="pair num">
          <div>
            <b>{fmt.number(now.eExp, 1)}</b>
            <span>{t('live.export.sold')}</span>
          </div>
          <div>
            <b>{fmt.number(now.eImp, 1)}</b>
            <span>{t('live.self.imported')}</span>
          </div>
        </div>
        <div className="k">
          {t('live.export.soldNote', { p: now.ePv > 0.05 ? fmt.percent((now.eExp / now.ePv) * 100) : '—' })}
        </div>
      </section>

      <section className="card stat rise" style={{ animationDelay: '.24s' }}>
        <div className="k">{t('live.export.strings')}</div>
        <div className="strs">
          {strings.map(([n, kw]) => (
            <div className="str" key={n}>
              <b>PV{n}</b>
              <div className="bar">
                <div
                  style={{
                    width: `${((Math.max(0, kw ?? 0) / sMax) * 100).toFixed(1)}%`,
                    background: 'var(--solar)',
                  }}
                />
              </div>
              <span className="num">{now.gap || kw === null ? '—' : `${fmt.number(kw, 2)} kW`}</span>
            </div>
          ))}
        </div>
        <div className="k">
          {!hasStrings
            ? '—'
            : sd >= 0.5
              ? t('live.export.strNote', {
                  d: fmt.percent(sd),
                  a: fmt.number(now.ePv1 ?? 0, 1),
                  b: fmt.number(now.ePv2 ?? 0, 1),
                })
              : t('live.export.strBal')}
        </div>
      </section>
    </div>
  );
}

/** Self-consumption: self-sufficiency, battery, grid exchange and the share of solar used on site. */
export function SelfCards({ ctx }: { ctx: DeriveCtx }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const { now, m } = ctx;
  const soc = now.soc;
  const pct = fmt.lang === 'fa' ? '٪' : '%';
  const selfSuff = now.eLoad > 0.05 ? Math.round(((now.eLoad - now.eImp) / now.eLoad) * 100) : 0;
  const selfCons = now.ePv > 0.05 ? Math.round(((now.ePv - now.eExp) / now.ePv) * 100) : 0;
  const rd = readiness({ ...ctx, typicalKw: now.batt < 0 ? -now.batt : ctx.typicalKw }, now.outage);
  const note =
    now.gap || soc === null
      ? t('battery.runtimeUnknown')
      : now.batt < -0.02 && rd.hours !== null && rd.loadKw !== null
        ? t('battery.runtimeAt', { d: fmt.duration(rd.hours), l: fmt.number(rd.loadKw, 2) })
        : t('live.self.standby');
  const net = now.eExp - now.eImp;
  const netNote =
    Math.abs(net) < 0.05
      ? t('live.self.netBal')
      : net > 0
        ? t('live.self.netOut', { v: fmt.number(net, 1) })
        : t('live.self.netIn', { v: fmt.number(-net, 1) });

  return (
    <div className="mini">
      <section className="card stat rise" style={{ animationDelay: '.12s' }}>
        <div className="k">{t('live.self.suff')}</div>
        <div className="big num">
          <span>{fmt.number(selfSuff)}</span>
          <small>{pct}</small>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="bar">
            <div style={{ width: `${selfSuff}%`, background: 'var(--ink)' }} />
          </div>
          <div className="k">{t('live.self.suffNote')}</div>
        </div>
      </section>
      <section className="card stat rise" style={{ animationDelay: '.16s' }}>
        <div className="k">{t('live.self.batt', { cap: m.CAP === null ? '—' : fmt.number(m.CAP, 2) })}</div>
        <div className="big num">
          <span>{soc === null ? '—' : fmt.number(Math.round(soc * 100))}</span>
          <small>{pct}</small>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="bar">
            <div style={{ width: `${Math.round((soc ?? 0) * 100)}%`, background: 'var(--batt)' }} />
          </div>
          <div className="k">{note}</div>
        </div>
      </section>
      <section className="card stat rise" style={{ animationDelay: '.2s' }}>
        <div className="k">{t('live.gridToday')}</div>
        <div className="pair num">
          <div>
            <b>{fmt.number(now.eExp, 1)}</b>
            <span>{t('live.self.exported')}</span>
          </div>
          <div>
            <b>{fmt.number(now.eImp, 1)}</b>
            <span>{t('live.self.imported')}</span>
          </div>
        </div>
        <div className="k">{netNote}</div>
      </section>
      <section className="card stat rise" style={{ animationDelay: '.24s' }}>
        <div className="k">{t('live.self.used')}</div>
        <div className="big num">
          <span>{fmt.number(selfCons)}</span>
          <small>{pct}</small>
        </div>
        <div className="k">{t('live.self.co2', { v: fmt.number(now.ePv * CO2_KG_PER_KWH, 1) })}</div>
      </section>
    </div>
  );
}

interface EnergyPart {
  label: string;
  color: string;
  v: number | null;
}

function CounterBars({ parts }: { parts: EnergyPart[] }) {
  const fmt = useFormatter();
  const max = Math.max(0.01, ...parts.map((p) => p.v ?? 0));
  return (
    <dl className="today-counters">
      {parts.map((part) => (
        <div key={part.label}>
          <dt>
            <i style={{ background: part.color }} />
            {part.label}
          </dt>
          <dd className="bar" aria-hidden="true">
            {part.v !== null && (
              <span style={{ width: `${(part.v / max) * 100}%`, background: part.color }} />
            )}
          </dd>
          <dd className="num" dir="ltr">
            {part.v === null ? '—' : `${fmt.number(part.v, 1)} kWh`}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function TodaySoFar({ ctx, view, replaying }: { ctx: DeriveCtx; view: LiveView; replaying: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const { now, m, hour } = ctx;
  const observed = !replaying || m.pts.some((point) => point.h <= hour);
  const trustedZeros = m.simulated || view.live.source === 'simulator';
  const measured = (v: number) => (observed && (v > 0 || trustedZeros) ? v : null);
  const production = measured(now.ePv);
  const observedAt = Date.parse(isoAt(m.date, 0)) + hour * 3_600_000;
  const loggedHours = outageHours(m.date, view.outages, observedAt, view.outageCoverageKnown);
  const frameHours = m.spans.reduce(
    (sum, span) => sum + Math.max(0, Math.min(span.e ?? hour, hour) - span.s),
    0,
  );
  const duration = Math.max(loggedHours ?? 0, frameHours);
  const occurred = now.outage || duration > 0;
  const todayRecords =
    replaying || m.simulated
      ? []
      : view.outages.filter(
          (record) =>
            record.start.slice(0, 10) === m.date &&
            Date.parse(record.start) <= observedAt &&
            (record.end === null || Date.parse(record.end) <= observedAt),
        );
  const solar = todayRecords.length
    ? todayRecords.reduce((sum, record) => sum + record.solarKwh, 0)
    : now.eOutSolar;
  const battery = todayRecords.length
    ? todayRecords.reduce((sum, record) => sum + record.batteryKwh, 0)
    : now.eOutBatt;
  const outE = solar + battery;
  const peak = peakOf(m, hour);
  return (
    <section className="card today-card rise">
      <h2>{t('live.today.title')}</h2>
      <div className="split">
        <h3>{t('live.today.energyCounters')}</h3>
        <CounterBars
          parts={[
            { label: t('live.legend.prod'), color: 'var(--solar)', v: production },
            { label: t('live.today.soldGrid'), color: 'var(--grid)', v: measured(now.eExp) },
            { label: t('live.today.charged'), color: 'var(--batt)', v: measured(now.eChg) },
          ]}
        />
        <p className="today-note">
          {t(replaying ? 'live.today.frameBoundaries' : 'live.today.counterBoundaries')}
        </p>
        {view.profile === 'self-consumption' && (
          <CounterBars
            parts={[
              { label: t('live.today.loadCounters'), color: 'var(--ink)', v: measured(now.eLoad) },
              { label: t('live.today.fromBatt'), color: 'var(--batt)', v: measured(now.eDis) },
              { label: t('live.today.fromGrid'), color: 'var(--grid)', v: measured(now.eImp) },
            ]}
          />
        )}
      </div>
      {view.profile === 'export-sale' && (
        <div className="today-backup">
          <div className="split-h">
            <h3>{t('live.today.backupSupply')}</h3>
            {occurred && <span>{fmt.duration(duration)}</span>}
          </div>
          {occurred && outE > 0 ? (
            <>
              <p>{t('live.today.estimatedSupply', { v: fmt.number(outE, 2) })}</p>
              <div className="stack" aria-hidden="true">
                <span style={{ width: `${(solar / outE) * 100}%`, background: 'var(--solar)' }} />
                <span style={{ width: `${(battery / outE) * 100}%`, background: 'var(--batt)' }} />
              </div>
              <div className="keys">
                <div>
                  <i style={{ background: 'var(--solar)' }} />
                  {t('live.today.solarDirect')} <b className="num">{fmt.kwh(solar, 2)} kWh</b>
                </div>
                <div>
                  <i style={{ background: 'var(--batt)' }} />
                  {t('live.today.fromBatt')} <b className="num">{fmt.kwh(battery, 2)} kWh</b>
                </div>
              </div>
            </>
          ) : (
            <p>
              {t(
                occurred
                  ? 'live.today.supplyUnknown'
                  : loggedHours === 0
                    ? 'live.today.outNone'
                    : 'live.today.outUnknown',
              )}
            </p>
          )}
        </div>
      )}
      <div className="kpis">
        <div>
          <span className="k">{t('live.today.kYield')}</span>
          <b className="num">
            {production !== null && m.KWP > 0 ? (
              <>
                {fmt.number(production / m.KWP, 2)} <small>kWh/kWp</small>
              </>
            ) : (
              '—'
            )}
          </b>
        </div>
        <div>
          <span className="k">{t('live.today.kPeak')}</span>
          <b className="num">
            {peak ? (
              <>
                {fmt.number(peak.pv, 2)} <small>kW · {fmt.clock(peak.h)}</small>
              </>
            ) : (
              '—'
            )}
          </b>
        </div>
        <div>
          <span className="k">{t('live.today.kCo2')}</span>
          <b className="num">
            {production === null ? (
              '—'
            ) : (
              <>
                {fmt.number(production * CO2_KG_PER_KWH, 1)} <small>{t('live.today.kg')}</small>
              </>
            )}
          </b>
        </div>
      </div>
      <p className="today-note co2-factor">
        {t('live.today.co2Factor', { v: fmt.number(CO2_KG_PER_KWH, 2) })}
      </p>
    </section>
  );
}

/** Export-sale: the next (or current) outage and whether the battery covers it, plus the log. */
export function OutagesCard({ view, ctx, inOut, live }: CardProps & { live: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const next = nextOutage(ctx, inOut);
  const rows = outageRows(ctx, view.outages, live, view.model.date);

  let k: string;
  let when: string;
  let note: string;
  let dot = '';
  switch (next.kind) {
    case 'unknown':
      k = t('live.outages.nextUnknownK');
      when = t('live.outages.nextUnknown');
      note = t('live.outages.nextUnknownNote');
      dot = 'unk';
      break;
    case 'limited':
      k = t('live.outages.nextK');
      when = `${t(next.when === 'today' ? 'common.today' : 'common.tomorrow')} ${fmt.outageRange(next.w.s, next.w.e)}`;
      note = t('battery.limitExceeded');
      dot = 'warn';
      break;
    case 'today':
      k = t('live.outages.nextK');
      when = `${t('common.today')} ${fmt.outageRange(next.w.s, next.w.e)}`;
      dot = next.ok ? '' : 'warn';
      note = next.ok
        ? t('live.outages.covOk', { need: fmt.number(next.need, 1), have: fmt.number(next.have, 1) })
        : t('live.outages.covNo', {
            need: fmt.number(next.need, 1),
            have: fmt.number(next.have, 1),
            short: fmt.duration(next.shortHours),
          });
      break;
    case 'tomorrow':
      k = t('live.outages.nextK');
      when = `${t('common.tomorrow')} ${fmt.outageRange(next.w.s, next.w.e)}`;
      dot = next.ok ? '' : 'warn';
      note = next.ok
        ? t('live.outages.covTomorrow', { have: fmt.number(next.have, 1), need: fmt.number(next.need, 1) })
        : t('live.outages.covNo', {
            need: fmt.number(next.need, 1),
            have: fmt.number(next.have, 1),
            short: fmt.duration(next.shortHours),
          });
      break;
    default:
      k = t('live.outages.nowK');
      when = next.e === null ? `${fmt.clock(next.s)}…` : fmt.outageRange(next.s, next.e);
      if (next.onSolar)
        note =
          next.e === null
            ? t('live.outages.covNowSunOpen')
            : t('live.outages.covNowSun', { end: fmt.outageEnd(next.e) });
      else if (next.exceedsLimit) {
        note = t('battery.limitExceeded');
        dot = 'warn';
      } else if (next.hoursLeft === null) note = t('battery.runtimeUnknown');
      else if (next.e === null) note = t('live.outages.covNowOpen', { d: fmt.duration(next.hoursLeft) });
      else if (next.ok) note = t('live.outages.covNowOk', { end: fmt.outageEnd(next.e) });
      else {
        note = t('live.outages.covNowNo', { short: fmt.duration(next.shortHours) });
        dot = 'warn';
      }
  }

  return (
    <section
      className="card rise outages"
      style={{ animationDelay: '.32s' }}
      aria-label={t('live.outages.title')}
    >
      <div className="card-h">
        <h2>{t('live.outages.title')}</h2>
        <Link to="/battery" className="lnk">
          {t('live.outages.all')}
        </Link>
      </div>
      <div className="next">
        <div className="next-h">
          <span className="k">{k}</span>
          <b className="num">{when}</b>
        </div>
        <div className="next-b">
          <span className={`ok-dot ${dot}`} />
          <span>{note}</span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="k" style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          {t('live.outages.none')}
        </p>
      ) : (
        <ol className="olog">
          {rows.map((r) => (
            <li key={r.key} className={r.live ? 'live' : undefined}>
              <div className="d">
                <b>
                  {r.ago === 0
                    ? t('common.today')
                    : r.ago === 1
                      ? t('common.yesterday')
                      : fmt.longDate(new Date(r.startedAt))}
                </b>
                <span className="num">
                  {r.live || r.e === null
                    ? `${t('fmt.rng', { a: fmt.clock(r.s), b: '…' })} · ${t('live.outages.ongoing')}`
                    : fmt.range(r.s, r.e)}
                </span>
              </div>
              <div className="u num">
                <b>{fmt.duration(r.hours)}</b>
                <span>{t('live.outages.logUse', { v: fmt.number(r.usedKwh, 1) })}</span>
              </div>
              <div className="m num">
                <div className="bar">
                  <div
                    style={{
                      width: `${Math.round((r.minSoc ?? 0) * 100)}%`,
                      background: r.minSoc !== null && r.minSoc < 0.35 ? 'var(--alert)' : 'var(--batt)',
                    }}
                  />
                </div>
                <span>
                  {t('live.outages.logMin', { v: r.minSoc === null ? '—' : fmt.percent(r.minSoc * 100) })}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const ICONS = {
  warn: (
    <svg width="20" height="20" viewBox="0 0 20 20" style={{ stroke: 'var(--solar-ink)' }} aria-hidden="true">
      <path d="M10 3 L18 16.5 H2 Z" />
      <path d="M10 8.5 V11.5" />
      <path d="M10 14 V14.2" />
    </svg>
  ),
  gap: (
    <svg width="20" height="20" viewBox="0 0 20 20" style={{ stroke: 'var(--muted)' }} aria-hidden="true">
      <path d="M3 8 Q10 2 17 8" />
      <path d="M6 11 Q10 8 14 11" />
      <path d="M10 14.5 V14.6" />
      <path d="M3 3 L17 17" />
    </svg>
  ),
  info: (
    <svg width="20" height="20" viewBox="0 0 20 20" style={{ stroke: 'var(--grid)' }} aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9 V14" />
      <path d="M10 6 V6.2" />
    </svg>
  ),
  ok: (
    <svg width="20" height="20" viewBox="0 0 20 20" style={{ stroke: 'var(--batt)' }} aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      <path d="M6.5 10.2 L9 12.6 L13.5 7.6" />
    </svg>
  ),
};

interface Note {
  key: string;
  icon: keyof typeof ICONS;
  title: string;
  body: string;
  action?: { label: string; to: string };
}

function lastEndedOutage(outages: OutageRecord[], nowMs: number): OutageRecord | undefined {
  return outages.find(
    (o) =>
      !o.ongoing && o.end !== null && Date.parse(o.end) <= nowMs && nowMs - Date.parse(o.end) < 48 * 3600e3,
  );
}

/** "Needs attention": string imbalance, data gaps, an unconfirmed tariff — and, for a home plant, the last outage. */
export function AttentionCard({ view, ctx, exp }: { view: LiveView; ctx: DeriveCtx; exp: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const { now, m, hour } = ctx;
  const nowMs = Date.parse(isoAt(view.today, 0)) + hour * 3_600_000;
  const notes: Note[] = [];

  const sd = stringGapPct(now);
  if (!now.gap && sd >= 3)
    notes.push({
      key: 'str',
      icon: 'warn',
      title: t('live.attention.stringT', { d: fmt.percent(sd) }),
      body: t('live.attention.stringD'),
    });
  for (const [a, b] of m.gaps) {
    if (hour >= b) {
      notes.push({
        key: `gap${a}`,
        icon: 'gap',
        title: t('live.attention.gapT', { m: fmt.number(Math.round((b - a) * 60)), r: fmt.range(a, b) }),
        body: t('live.attention.gapD'),
      });
    }
  }
  if (!exp) {
    const o = lastEndedOutage(view.outages, nowMs);
    if (o && o.end && o.durationMinutes !== null) {
      const d = new Date(o.start);
      notes.push({
        key: 'out',
        icon: 'ok',
        title: t('live.attention.outageT', {
          when: diffDays(o.start.slice(0, 10), view.today) === 1 ? t('common.yesterday') : fmt.shortDate(d),
          range: fmt.range(hourOfDay(o.start), hourOfDay(o.end)),
        }),
        body: t('live.attention.outageD', { d: fmt.durationMinutes(o.durationMinutes) }),
      });
    }
  }
  if (exp && view.tariff !== null && !view.tariffConfirmed) {
    notes.push({
      key: 'tariff',
      icon: 'info',
      title: t('live.attention.tariffT'),
      body: t('live.attention.tariffD', { v: fmt.number(view.tariff) }),
      action: { label: t('live.attention.tariffA'), to: '/settings' },
    });
  }

  return (
    <section
      className="card rise"
      style={{ display: 'flex', flexDirection: 'column', gap: 16, animationDelay: exp ? '.36s' : '.32s' }}
      aria-label={t('live.attention.title')}
    >
      <div className="card-h" style={{ margin: 0 }}>
        <h2>{t('live.attention.title')}</h2>
        <Link to="/devices" className="lnk">
          {t('live.attention.all')}
        </Link>
      </div>
      {notes.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>{t('live.attention.none')}</p>
      ) : (
        <div
          className={exp ? 'notes' : undefined}
          style={exp ? undefined : { display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          {notes.map((n) => (
            <div className="note" key={n.key}>
              {ICONS[n.icon]}
              <div>
                <b>{n.title}</b>
                <span>{n.body}</span>
                {n.action && (
                  <>
                    <br />
                    <Link to={n.action.to} className="act">
                      {n.action.label}
                    </Link>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
