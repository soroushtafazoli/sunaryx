import { useTranslation } from 'react-i18next';
import { Approx } from '@/features/live/Approx';
import { useFormatter } from '@/lib/useFormatter';
import { selfSufficiencyPct } from './model';
import type { Agg, Period } from './model';

interface Props {
  agg: Agg;
  period: Period;
  exp: boolean;
  tariff: number | null;
  currency: string | null;
  tariffConfirmed: boolean;
  kwp: number;
}

function Tile({
  k,
  v,
  s,
  extra,
  tone,
}: {
  k: React.ReactNode;
  v: React.ReactNode;
  s?: React.ReactNode;
  extra?: React.ReactNode;
  tone?: 'solar' | 'grid' | 'batt';
}) {
  return (
    <div className="kpi" data-accent={tone}>
      <span className="k">{k}</span>
      <span className="v num history-value-enter">{v}</span>
      {s ? <span className="s">{s}</span> : null}
      {extra}
    </div>
  );
}

/** The period's headline numbers: production, sales and income, outages and specific yield — or, for a
 *  self-consumption home, use, export, import and self-sufficiency. */
export function Kpis({ agg: a, period, exp, tariff, currency, tariffConfirmed, kwp }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const kwh = (v: number | null, d = 1) =>
    v === null ? (
      '—'
    ) : v >= 1000 ? (
      <>
        {fmt.number(v / 1000, 2)} <small>{t('history.mwh')}</small>
      </>
    ) : (
      <>
        {fmt.number(v, d)} <small>kWh</small>
      </>
    );
  const model = a.clear > 0.2 ? t('history.ofModel', { p: fmt.percent((a.prod / a.clear) * 100) }) : '—';

  if (exp) {
    const income = a.sold === null || tariff === null || !currency ? null : a.sold * tariff;
    return (
      <div className="kpi-grid">
        <Tile
          tone="solar"
          k={t('history.kProd')}
          v={kwh(a.n ? a.prod : null)}
          s={
            a.missing.length
              ? `${model} · ${t('history.daysWithData', { n: fmt.number(a.n), m: fmt.number(a.n + a.missing.length) })}`
              : model
          }
        />
        <Tile
          tone="grid"
          k={t('history.kSold')}
          v={kwh(a.sold)}
          s={
            a.sold !== null && a.prod > 0.1
              ? t('history.ofProd', { p: fmt.percent((a.sold / a.prod) * 100) })
              : '—'
          }
        />
        <Tile
          tone="batt"
          k={
            <>
              {t('history.kInc')} <Approx confirmed={tariffConfirmed} />
            </>
          }
          v={
            <>
              {income === null ? (
                '—'
              ) : (
                <>
                  {income >= 1e6 ? fmt.moneyShort(income) : fmt.income(income)} <small>{currency}</small>
                </>
              )}
            </>
          }
          s={
            tariff === null || !currency
              ? '—'
              : t('history.metricRate', { value: fmt.rate(tariff), currency })
          }
        />
        <Tile
          k={t('history.kOut')}
          v={a.outageHoursKnown ? fmt.number(a.outages.length) : '—'}
          s={
            a.outages.length
              ? t('history.outSub', {
                  d: fmt.durationMinutes(a.outageMinutes),
                  e: fmt.number(a.fromBatteryKwh, 1),
                })
              : t(a.outageHoursKnown ? 'history.outNone' : 'common.noData')
          }
        />
        {period === 'day' ? (
          <Tile
            k={t('history.kYield')}
            v={
              <>
                {a.n ? fmt.number(a.prod / kwp, 2) : '—'} <small>{t('history.kwhkwp')}</small>
              </>
            }
            s={t('history.fphSub')}
          />
        ) : (
          <Tile
            k={t('history.kYield')}
            v={
              <>
                {a.n ? fmt.number(a.prod / kwp / a.n, 2) : '—'} <small>{t('history.kwhkwp')}</small>
              </>
            }
            s={t('history.yieldSub')}
          />
        )}
      </div>
    );
  }

  const ss = Math.round(selfSufficiencyPct(a));
  return (
    <div className="kpi-grid">
      <Tile tone="solar" k={t('history.kProd')} v={kwh(a.n ? a.prod : null, 0)} s={model} />
      <Tile
        k={t('history.kUse')}
        v={kwh(a.n ? a.use : null, 0)}
        s={t('history.useSub', { n: fmt.number(a.n) })}
      />
      <Tile k={t('history.kExp')} v={kwh(a.sold, 0)} s={t('history.expSub')} />
      <Tile k={t('history.kImp')} v={kwh(a.n ? a.imp : null, 0)} s={t('history.impSub')} />
      <Tile
        k={t('history.kSS')}
        v={
          <>
            {a.n ? fmt.number(ss) : '—'}
            <small>{fmt.lang === 'fa' ? '٪' : '%'}</small>
          </>
        }
        extra={
          <div className="bar">
            <div style={{ width: `${ss}%`, background: 'var(--ink)' }} />
          </div>
        }
      />
    </div>
  );
}
