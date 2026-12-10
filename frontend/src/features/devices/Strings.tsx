import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LiveResponse } from '@/api/types';
import { Icon } from '@/layout/icons';
import { AnchoredChartTooltip } from '@/layout/AnchoredChartTooltip';
import { useFormatter } from '@/lib/useFormatter';
import { STRING_WARN_PCT, stringGap } from './model';

interface Props {
  live: LiveResponse;
  /** The last 7 days' string gaps (%), oldest first, or null. */
  week: (number | null)[] | null;
  stale: boolean;
}

/** PV1 / PV2 power now and today, with a warning when one string trails the other. */
export function PvStrings({ live, week, stale }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const tipId = useId();
  const [active, setActive] = useState<{ index: number; anchor: HTMLSpanElement } | null>(null);
  const gapLabel = (value: number | null) => (value === null ? t('common.noData') : fmt.percent(value, 1));
  const kwp = live.plant.peakPowerKw;
  const max = kwp / 2;
  const strings = [
    { n: 'PV1', w: stale ? null : live.power.pv1W, e: live.today.pv1Kwh },
    { n: 'PV2', w: stale ? null : live.power.pv2W, e: live.today.pv2Kwh },
  ];
  const gap = stringGap(live.today.pv1Kwh, live.today.pv2Kwh);
  const warn = !stale && gap >= STRING_WARN_PCT;
  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="card-h" style={{ margin: 0 }}>
        <h2>{t('devices.pvT')}</h2>
        <span>{t('devices.pvS', { kwp: fmt.number(kwp, Number.isInteger(kwp) ? 0 : 1) })}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {strings.map((s) => (
          <div key={s.n} className="pvs">
            <div className="pvs-h num">
              <b>{s.n}</b>
              <span>
                <b>{s.w === null ? '—' : `${fmt.kw(s.w, 2)} kW`}</b>
                {s.e !== null && (
                  <span className="m"> {t('devices.pvTodayV', { v: fmt.number(s.e, 1) })}</span>
                )}
              </span>
            </div>
            <div className="pvbar" aria-hidden="true">
              <div
                style={{ width: `${s.w === null ? 0 : Math.min(100, (s.w / 1000 / max) * 100).toFixed(1)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      {!stale && live.today.pv1Kwh !== null && live.today.pv1Kwh > 0.3 && live.today.pv2Kwh !== null && (
        <div className="strwarn">
          <div className="t">
            <div>
              {warn ? (
                <Icon name="warn" />
              ) : (
                <span style={{ color: 'var(--batt)', display: 'inline-flex' }}>
                  <Icon name="ok" />
                </span>
              )}
              <span style={{ fontSize: 15, color: 'var(--ink)' }}>
                {warn ? t('devices.strT', { p: fmt.percent(gap, 1) }) : t('devices.strOkT')}
              </span>
            </div>
            <span>{warn ? t('devices.strD') : t('devices.strOkD', { p: fmt.percent(gap, 1) })}</span>
          </div>
          {week && (
            <div className="spark7">
              <div role="group" aria-label={t('devices.str7')} onMouseLeave={() => setActive(null)}>
                {week.map((v, i) => (
                  <span
                    key={i}
                    role="img"
                    tabIndex={0}
                    className={v === null ? 'missing-reading' : v >= STRING_WARN_PCT ? 'hi' : undefined}
                    style={{ height: `${v === null ? 0 : Math.min(100, (v / 7) * 100).toFixed(0)}%` }}
                    aria-label={gapLabel(v)}
                    aria-describedby={active?.index === i ? tipId : undefined}
                    onMouseEnter={(event) => setActive({ index: i, anchor: event.currentTarget })}
                    onFocus={(event) => setActive({ index: i, anchor: event.currentTarget })}
                    onBlur={() => setActive(null)}
                    onClick={(event) => setActive({ index: i, anchor: event.currentTarget })}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setActive(null);
                    }}
                  />
                ))}
              </div>
              <span>{t('devices.str7')}</span>
              <AnchoredChartTooltip
                id={tipId}
                details={
                  active
                    ? {
                        anchor: active.anchor,
                        heading: gapLabel(week[active.index] ?? null),
                        rows: [],
                      }
                    : null
                }
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
