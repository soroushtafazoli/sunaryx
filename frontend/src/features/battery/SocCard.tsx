import { useTranslation } from 'react-i18next';
import type { IsoDate } from '@/api/types';
import { dayAnchor } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import { SOC_H, SOC_W } from './model';
import type { SocChart } from './model';

interface Props {
  chart: SocChart;
  days: IsoDate[];
  today: IsoDate;
  reserve: number | null;
  exp: boolean;
}

const Y = (soc: number) => 200 - soc * 184;

/** Battery charge over the last week, with the outages as shaded bands and the reserve as a dashed line. */
export function SocCard({ chart, days, today, reserve, exp }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const pct = (v: number) => fmt.percent(v);
  return (
    <section
      className="card rise"
      style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <div className="card-h" style={{ margin: 0, flexWrap: 'wrap' }}>
        <h2>{t('battery.socTitle')}</h2>
        <div className="lg">
          <div>
            <span className="lnk" style={{ borderColor: 'var(--batt)' }} />
            <span>{t('battery.lgSoc')}</span>
          </div>
          {exp && (
            <div>
              <span
                className="sw"
                style={{
                  background: 'color-mix(in srgb, var(--alert) 18%, transparent)',
                  border: '1px solid var(--alert)',
                }}
              />
              <span>{t('battery.lgOut')}</span>
            </div>
          )}
          <div>
            <span className="ln" style={{ borderTopStyle: 'dashed', borderColor: 'var(--ink)' }} />
            <span>{t('battery.lgRes')}</span>
          </div>
          <div>
            <span className="hatch" />
            <span>{t('battery.lgGap')}</span>
          </div>
        </div>
      </div>
      <div className="lc" style={{ height: 220 }}>
        {exp &&
          chart.outages.map((b, i) => (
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
          viewBox={`0 0 ${SOC_W} ${SOC_H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t('battery.socTitle')}
        >
          <path className="l-mid" d={`M 0 ${Y(0.5)} L ${SOC_W} ${Y(0.5)} M 0 ${Y(1)} L ${SOC_W} ${Y(1)}`} />
          {reserve !== null && <path className="l-res" d={`M 0 ${Y(reserve)} L ${SOC_W} ${Y(reserve)}`} />}
          <path className="l-socf" d={chart.fill} />
          <path className="l-soc" d={chart.line} />
          <path className="l-mid" d={`M 0 200 L ${SOC_W} 200`} style={{ stroke: 'var(--muted)' }} />
        </svg>
        {exp &&
          chart.marks.map((m, i) => (
            <span
              key={i}
              className="mk num"
              style={{ left: `${m.left.toFixed(2)}%`, top: `${m.top.toFixed(1)}%` }}
            >
              {pct(m.pct)}
            </span>
          ))}
        {chart.nowLeft !== null && <div className="now" style={{ left: `${chart.nowLeft.toFixed(2)}%` }} />}
        <span className="lab mut num" style={{ right: 4, top: `calc(${(Y(1) / 2.2).toFixed(1)}% - 18px)` }}>
          {pct(100)}
        </span>
        <span className="lab mut num" style={{ right: 4, top: `calc(${(Y(0.5) / 2.2).toFixed(1)}% - 18px)` }}>
          {pct(50)}
        </span>
        {reserve !== null && (
          <span
            className="lab num"
            style={{ left: 4, top: `calc(${(Y(reserve) / 2.2).toFixed(1)}% - 18px)` }}
          >
            {t('battery.lgRes')} {pct(reserve * 100)}
          </span>
        )}
      </div>
      <div className="lticks num" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((d) => (
          <span key={d}>{d === today ? t('battery.todayShort') : fmt.dayShort(dayAnchor(d))}</span>
        ))}
      </div>
      <div className="cap" style={{ margin: 0 }}>
        {exp && chart.lowest
          ? t('battery.socCapExp', {
              m: pct(chart.lowest.pct),
              d: fmt.weekday(dayAnchor(chart.lowest.date)),
            })
          : t('battery.socCapSelf')}
      </div>
    </section>
  );
}
