import { useTranslation } from 'react-i18next';
import type { IsoDate } from '@/api/types';
import { dayAnchor } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import type { Lang } from '@/settings/types';
import { BarChart } from './BarChart';
import type { BarItem } from './BarChart';
import { calOf, groupByMonth } from './model';
import type { DayRow, Period } from './model';
import type { Metric } from './metrics';

interface Props {
  metric: Metric;
  period: Period;
  rows: DayRow[];
  read(row: DayRow): number | null;
  lang: Lang;
  tariff: number | null;
  currency: string;
  tariffConfirmed: boolean;
  provenance?: string;
  onDrill(period: Period, date: IsoDate): void;
}

export function MetricBars({
  metric,
  period,
  rows,
  read,
  lang,
  tariff,
  currency,
  tariffConfirmed,
  provenance,
  onDrill,
}: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const label = t(`history.metrics.${metric}`);
  const tone = { production: 'solar', export: 'grid', income: 'battery', outage: 'w' }[metric];
  const unit = metric === 'income' ? currency : metric === 'outage' ? t('history.hoursUnit') : 'kWh';
  const digits = metric === 'income' && currency === t('common.toman') ? 0 : 2;
  const groups = period === 'year' ? groupByMonth(rows, lang).map((g) => g.rows) : rows.map((r) => [r]);
  const items = groups.map((group): BarItem => {
    const first = group[0]!;
    const date = dayAnchor(first.date);
    const calendar = calOf(lang, first.date);
    const eligible = group.filter((r) => r.status !== 'future');
    const values = eligible.map(read).filter((value) => value !== null);
    const partial = group.some((r) => r.today);
    const head = period === 'year' ? fmt.monthYear(date) : fmt.longDate(date);
    const total = values.reduce((sum, value) => sum + value, 0);
    const value = values.length ? `${fmt.number(total, digits)} ${unit}` : t('common.noData');
    const missing = eligible.filter((r) => r.status !== 'before').length > values.length;
    const tipRows: BarItem['tipRows'] = [[label, value, tone]];
    if (missing && values.length) tipRows.push([t('history.metricPartial'), '']);
    return {
      key: first.date,
      longLabel:
        period === 'year'
          ? fmt.monthLabel(date)
          : period === 'month'
            ? fmt.number(calendar.d)
            : fmt.dayShort(date),
      shortLabel: fmt.number(period === 'year' ? calendar.m : calendar.d),
      major: period !== 'month' || calendar.d === 1 || calendar.d % 5 === 0,
      today: partial,
      kind: values.length ? 'data' : missing ? 'missing' : 'empty',
      value: total,
      clear: metric === 'production' && values.length ? first.clear : 0,
      use: 0,
      outage: false,
      tipHead: partial ? `${head} · ${t('history.tipPart')}` : head,
      tipRows,
      aria: [head, ...tipRows.map(([name, v]) => `${name} ${v}`)].join(' · '),
      ghost: 0,
    };
  });
  const hasMissing = items.some((item) => item.kind === 'missing' || item.tipRows.length > 1);
  const data = items.filter((item) => item.kind === 'data');
  const colour = {
    production: 'var(--solar)',
    export: 'var(--grid)',
    income: 'var(--batt)',
    outage: 'var(--alert)',
  }[metric];

  return (
    <>
      <div className="lg metric-legend">
        <div>
          <span className="sw" style={{ background: colour }} />
          {unit}
        </div>
        {metric === 'production' && (
          <div>
            <span className="ln" />
            {t('history.lgClear')}
          </div>
        )}
        {hasMissing && (
          <div>
            <span className="hatch" />
            {t('history.lgNoData')}
          </div>
        )}
      </div>
      {period === 'day' ? (
        <div className="metric-day">
          <strong className="num">{data[0]?.tipRows[0]?.[1] ?? t('common.noData')}</strong>
          {metric === 'production' && !!data[0]?.clear && (
            <span>{t('history.metricClear', { value: fmt.number(data[0].clear, 1) })}</span>
          )}
        </div>
      ) : items.some((item) => item.kind !== 'empty') ? (
        <BarChart
          items={items}
          showUse={false}
          dense={period === 'month'}
          unit={unit}
          color={colour}
          provenance={provenance}
          formatTick={metric === 'income' ? fmt.moneyShort : undefined}
          onSelect={(index) => {
            const group = groups[index];
            const first = group?.find((r) => read(r) !== null) ?? group?.[0];
            if (first) onDrill(period === 'year' ? 'month' : 'day', first.date);
          }}
        />
      ) : (
        <div className="nodata">{t('common.noData')}</div>
      )}
      {metric === 'income' && tariff !== null && (
        <p className="cap">
          {t(tariffConfirmed ? 'history.metricTariff' : 'history.metricTariffAssumed', {
            value: fmt.number(tariff, Number.isInteger(tariff) ? 0 : 2),
            currency,
          })}
        </p>
      )}
      {metric === 'outage' && <p className="cap">{t('history.metricOutageNote')}</p>}
      {hasMissing && period !== 'day' && <p className="cap">{t('history.metricMissingNote')}</p>}
    </>
  );
}
