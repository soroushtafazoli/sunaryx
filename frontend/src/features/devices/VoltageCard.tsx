import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import { hourOfDay } from '@/lib/dates';
import { V_H, V_LIMIT, V_NOMINAL, V_W, voltY } from './model';
import type { VoltageChart } from './model';

interface Props {
  chart: VoltageChart;
  /** The right edge of the window. */
  endMs: number;
  hasData: boolean;
}

/** Grid voltage over the last 24 hours: the line stops during an outage; hatched = no data arrived. */
export function VoltageCard({ chart, endMs, hasData }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const startMs = endMs - 24 * 3600 * 1000;
  const ticks = [0, 6, 12, 18].map((k) => ({
    clock: fmt.time(new Date(startMs + k * 3600000)),
    first: k === 0,
  }));
  const top = (v: number) => `${((voltY(v) / V_H) * 100 + 1).toFixed(1)}%`;

  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card-h" style={{ margin: 0 }}>
        <h2>{t('devices.gvT')}</h2>
        <span>{t('devices.gvS')}</span>
      </div>
      {hasData ? (
        <>
          <div className="lc">
            {chart.outages.map((b, i) => (
              <div
                key={`o${i}`}
                className="band out"
                style={{ left: `${b.left.toFixed(2)}%`, width: `${b.width.toFixed(2)}%` }}
              />
            ))}
            {chart.gaps.map((b, i) => (
              <div
                key={`g${i}`}
                className="band gap"
                style={{ left: `${b.left.toFixed(2)}%`, width: `${b.width.toFixed(2)}%` }}
              />
            ))}
            <svg
              viewBox={`0 0 ${V_W} ${V_H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`${t('devices.gvT')} · ${t('devices.gvS')}`}
            >
              <path className="l-lim" d={`M 0 ${voltY(V_LIMIT)} L ${V_W} ${voltY(V_LIMIT)}`} />
              <path className="l-mid" d={`M 0 ${voltY(V_NOMINAL)} L ${V_W} ${voltY(V_NOMINAL)}`} />
              <path className="l-v" d={chart.path} />
            </svg>
            <span
              className="lab r num"
              style={{ top: top(V_LIMIT), color: 'var(--solar-ink)', fontWeight: 500 }}
            >
              {t('devices.gvLim', { v: fmt.number(V_LIMIT) })}
            </span>
            <span className="lab r mut num" style={{ top: top(V_NOMINAL) }}>
              {fmt.number(V_NOMINAL) + ' V'}
            </span>
            {chart.outages.map((band, i) => (
              <span
                key={i}
                className="voltage-outage-label num"
                style={{ left: `clamp(4rem, ${band.left + band.width / 2}%, calc(100% - 4rem))` }}
              >
                {t('devices.gvOut', { d: fmt.durationMinutes(band.minutes) })}
              </span>
            ))}
            {chart.spike && (
              <span
                className="lab num"
                style={{ left: `calc(${chart.spike.left.toFixed(2)}% + 8px)`, top: 0, fontWeight: 500 }}
              >
                {t('devices.gvSpike', {
                  v: fmt.number(chart.spike.volts, 0),
                  h: fmt.clock(hourOfDay(chart.spike.at)),
                })}
              </span>
            )}
          </div>
          <div className="lticks num" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {ticks.map((k, i) => (
              <span key={i}>
                {k.first ? `${t('common.yesterday')} ` : ''}
                {k.clock}
              </span>
            ))}
          </div>
        </>
      ) : (
        <div className="state">{t('devices.gvNone')}</div>
      )}
      <div className="cap" style={{ margin: 0 }}>
        {t('devices.gvCap', {
          v: fmt.number(V_NOMINAL),
          lo: fmt.number(V_NOMINAL * 0.9),
          hi: fmt.number(V_LIMIT),
        })}
      </div>
    </section>
  );
}
