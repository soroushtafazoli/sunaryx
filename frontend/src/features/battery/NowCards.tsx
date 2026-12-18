import { CardIcon } from '@/layout/icons';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Icon } from '@/layout/icons';
import { useFormatter } from '@/lib/useFormatter';
import { batteryRuntime } from '@/lib/batteryRuntime';
import type { Coverage } from './model';

interface NowProps {
  soc: number | null;
  capacityKwh: number | null;
  reserve: number | null;
  /** + charging, − discharging (W). */
  batteryW: number | null;
  maxOutputKw: number | null;
  temperatureC: number | null;
  tempRange: { min: number; max: number } | null;
  chargedKwh: number;
  dischargedKwh: number;
  loadKw: number | null;
  exp: boolean;
  timeText: string;
}

/** The battery right now: charge, readiness for an outage, power, temperature. */
export function NowCard(p: NowProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const kw = (p.batteryW ?? 0) / 1000;
  const soc = p.soc;
  const st =
    p.batteryW === null
      ? { key: 'stUnknown', cls: 'idle', icon: 'dot' as const }
      : kw > 0.05
        ? { key: 'stCharge', cls: '', icon: 'up' as const }
        : kw < -0.05
          ? { key: 'stDis', cls: 'warn', icon: 'down' as const }
          : soc !== null && soc > 0.985
            ? { key: 'stFull', cls: '', icon: 'ok' as const }
            : { key: 'stIdle', cls: 'idle', icon: 'dot' as const };
  const { availableKwh, hours, exceedsLimit } = batteryRuntime(p);
  const rows: [string, string][] = [
    [
      t('battery.kPower'),
      p.batteryW === null
        ? '—'
        : kw > 0.05
          ? t('battery.pCharge', { v: fmt.number(kw, 2) })
          : kw < -0.05
            ? t('battery.pDis', { v: fmt.number(-kw, 2) })
            : t('battery.pIdle'),
    ],
    ...(p.temperatureC === null
      ? []
      : ([
          [
            t('battery.kTemp'),
            p.tempRange && p.tempRange.max - p.tempRange.min >= 1
              ? t('battery.tempV', {
                  n: fmt.number(p.temperatureC),
                  a: fmt.number(p.tempRange.min),
                  b: fmt.number(p.tempRange.max),
                })
              : `${fmt.number(p.temperatureC)}°C`,
          ],
        ] as [string, string][])),
    [t('battery.kCap'), p.capacityKwh === null ? '—' : `${fmt.number(p.capacityKwh, 2)} kWh`],
    [
      t('battery.kToday'),
      t('battery.todayV', { c: fmt.number(p.chargedKwh, 1), d: fmt.number(p.dischargedKwh, 1) }),
    ],
  ];

  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="dev-h">
        <div>
          <h2>
            <CardIcon name="battery" />
            {t('battery.nowTitle')}
          </h2>
          <span className="s">{t('battery.nowSub', { t: p.timeText })}</span>
        </div>
        <span className={`chip ${st.cls}`.trim()}>
          <Icon name={st.icon} />
          {t(`battery.${st.key}` as 'battery.stFull')}
        </span>
      </div>
      <div className="batt-now">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div
              className="cell"
              data-st={Math.abs(kw) > 0.05 ? 'act' : 'idle'}
              role="img"
              aria-label={t('battery.cellAria', { v: soc === null ? '—' : fmt.percent(soc * 100) })}
            >
              <div className="cell-body">
                <div className="cell-fill" style={{ width: `${((soc ?? 0) * 100).toFixed(1)}%` }} />
                <div className="cell-lbl num">{soc === null ? '—' : fmt.percent(soc * 100)}</div>
                {p.reserve !== null && (
                  <div className="cell-res" style={{ left: `${p.reserve * 100}%` }}>
                    <span>{t('battery.resL', { v: fmt.percent(p.reserve * 100) })}</span>
                  </div>
                )}
              </div>
              <div className="cell-cap" />
            </div>
            <div className="cell-scale num" aria-hidden="true">
              <span>{fmt.number(0)}</span>
              <span>{fmt.number(50)}</span>
              <span>{fmt.number(100)}</span>
            </div>
          </div>
          <div className="ready">
            <span>{t('battery.readyK')}</span>
            <b className="num">
              {exceedsLimit
                ? t('battery.limitExceeded')
                : hours === null
                  ? t('battery.runtimeUnknown')
                  : t('battery.readyV', { d: fmt.duration(hours) })}
            </b>
            {availableKwh !== null && p.reserve !== null && p.loadKw !== null && (
              <span>
                {t('battery.readyS', {
                  l: fmt.number(p.loadKw, 2),
                  u: fmt.number(availableKwh, 1),
                  r: fmt.percent(p.reserve * 100),
                })}
              </span>
            )}
            <span>{t(p.maxOutputKw === null ? 'battery.assumePrivate' : 'battery.assumeDemo')}</span>
          </div>
        </div>
        <div className="kv num">
          {rows.map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface NextProps {
  coverage: Coverage;
}

/** Will the battery last through the next scheduled outage? */
export function NextOutageCard({ coverage: c }: NextProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  return (
    <section className="card rise outages">
      <div className="card-h">
        <h2>
          <CardIcon name="schedule" />
          {t('battery.nextTitle')}
        </h2>
        <Link className="lnk" to="/settings#outage">
          {t('battery.editSched')}
        </Link>
      </div>
      <div className="next">
        <div className="next-h">
          <span className="k">{t(c.kind === 'off' ? 'battery.nxOff' : 'battery.nxK')}</span>
          <b className="num">
            {c.kind === 'off'
              ? '—'
              : `${t(c.when === 'today' ? 'common.today' : 'common.tomorrow')} ${fmt.outageRange(c.sched.s, c.sched.e)}`}
          </b>
        </div>
        <div className="next-b">
          <span
            className={`ok-dot${c.kind === 'off' || c.kind === 'unknown' ? ' unk' : c.kind === 'short' || c.kind === 'limited' ? ' warn' : ''}`}
          />
          <span>
            {c.kind === 'off' ? (
              t('battery.nxOffNote')
            ) : c.kind === 'limited' ? (
              t('battery.limitExceeded')
            ) : c.kind === 'unknown' ? (
              t('battery.runtimeUnknown')
            ) : (
              <>
                {c.kind === 'ok'
                  ? t('battery.nxOk', {
                      need: fmt.number(c.need, 1),
                      have: fmt.number(c.have, 1),
                      spare: fmt.duration(c.spareHours),
                    })
                  : t('battery.nxNo', {
                      need: fmt.number(c.need, 1),
                      have: fmt.number(c.have, 1),
                      short: fmt.duration(c.shortHours),
                    })}
              </>
            )}
          </span>
        </div>
      </div>
      {(c.kind === 'ok' || c.kind === 'short') && <CoverBar c={c} />}
    </section>
  );
}

function CoverBar({ c }: { c: Extract<Coverage, { kind: 'ok' | 'short' }> }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const top = Math.max(c.have, c.need, c.heavyNeed) * 1.08;
  const w = (v: number) => `${((Math.min(v, top) / top) * 100).toFixed(1)}%`;
  return (
    <div className="cover">
      <div
        className="cover-bar"
        role="img"
        aria-label={`${t('battery.cvHave')} ${fmt.number(c.have, 1)} kWh · ${t('battery.cvNeed')} ${fmt.number(c.need, 1)} kWh`}
      >
        <div className="have" style={{ width: w(c.have) }} />
        <div className="need" style={{ width: w(c.need) }} />
        {c.heavyKw && (
          <div
            style={{
              position: 'absolute',
              insetBlock: 0,
              left: w(c.heavyNeed),
              borderLeft: '2px solid var(--alert)',
            }}
          />
        )}
      </div>
      <div className="cover-k num">
        <span>
          <i
            style={{
              background: 'color-mix(in srgb, var(--batt) 35%, transparent)',
              border: '1px solid var(--batt)',
            }}
          />
          {t('battery.cvHave')} <b>{fmt.number(c.have, 1)} kWh</b>
        </span>
        <span>
          <i
            style={{
              background: 'repeating-linear-gradient(135deg, var(--ink) 0 2px, transparent 2px 5px)',
              opacity: 0.6,
            }}
          />
          {t('battery.cvNeed')} <b>{fmt.number(c.need, 1)} kWh</b>
        </span>
        {c.heavyKw && (
          <span>
            <i style={{ width: 2, background: 'var(--alert)' }} />
            {t('battery.cvHeavy', { l: fmt.number(c.heavyKw, 1) })} <b>{fmt.number(c.heavyNeed, 1)} kWh</b>
          </span>
        )}
      </div>
      {c.heavyKw && (
        <div className="hint">
          {c.heavyExceedsLimit
            ? t('battery.limitExceeded')
            : t('battery.heavyNote', { l: fmt.number(c.heavyKw, 1), d: fmt.duration(c.heavyHours) })}
        </div>
      )}
    </div>
  );
}
