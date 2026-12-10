import { useTranslation } from 'react-i18next';
import { dayAnchor } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import type { Formatter } from '@/lib/format';
import { BarChart } from './BarChart';
import type { BarItem } from './BarChart';
import { aggregate, calOf, groupByMonth, hasData, selfSufficiencyPct } from './model';
import type { Agg, DayRow, Period } from './model';
import type { Lang } from '@/settings/types';
import type { IsoDate } from '@/api/types';
import { outageSpan } from './metrics';

interface Props {
  period: 'week' | 'month' | 'year';
  rows: DayRow[];
  agg: Agg;
  lang: Lang;
  exp: boolean;
  tariff: number | null;
  currency: string | null;
  kwp: number;
  monitoringStart: IsoDate | null;
  nowClock: string;
  provenance?: string;
  onDrill(period: Period, anchor: IsoDate): void;
}

type TipKey =
  | `history.${'tipProd' | 'tipModel' | 'tipSold' | 'tipInc' | 'tipOut' | 'tipBatt' | 'outCnt' | 'tipUse' | 'tipExp' | 'tipImp' | 'tipSS'}`
  | 'common.noData';

function tipRows(
  t: (key: TipKey, values?: { v?: string; n?: string }) => string,
  fmt: Formatter,
  exp: boolean,
  tariff: number | null,
  currency: string | null,
  a: Agg,
  single: DayRow | null,
): [string, string, string?][] {
  const rows: [string, string, string?][] = [];
  const prod = a.prod;
  rows.push([t('history.tipProd'), `${fmt.number(prod, 1)} kWh`, 'solar']);
  if (a.clear > 0.2) rows.push([t('history.tipModel'), fmt.percent((prod / a.clear) * 100), 'model']);
  if (exp) {
    rows.push([
      t('history.tipSold'),
      a.sold === null ? t('common.noData') : `${fmt.number(a.sold, 1)} kWh`,
      'grid',
    ]);
    if (tariff !== null && a.sold !== null && currency)
      rows.push([t('history.tipInc'), `${fmt.moneyShort(a.sold * tariff)} ${currency}`, 'battery']);
    if (single) {
      for (const o of single.outages) {
        const span = outageSpan(single.date, o, Infinity);
        if (span)
          rows.push([t('history.tipOut'), o.end ? fmt.range(span.s, span.e) : `${fmt.clock(span.s)}…`, 'w']);
        if (o.start.slice(0, 10) === single.date)
          rows.push(['', t('history.tipBatt', { v: fmt.number(o.batteryKwh, 1) })]);
      }
    } else if (a.outages.length) {
      rows.push([
        t('history.tipOut'),
        `${t('history.outCnt', { n: fmt.number(a.outages.length) })} · ${fmt.durationMinutes(a.outageMinutes)}`,
        'w',
      ]);
    }
  } else {
    rows.push(
      [t('history.tipUse'), `${fmt.number(a.use, 1)} kWh`],
      [t('history.tipExp'), a.sold === null ? t('common.noData') : `${fmt.number(a.sold, 1)} kWh`, 'grid'],
      [t('history.tipImp'), `${fmt.number(a.imp, 1)} kWh`, 'grid'],
      [t('history.tipSS'), fmt.percent(selfSufficiencyPct(a))],
    );
  }
  return rows;
}

/** Bars for the days of a week or month, or the months of a year. */
export function PeriodBars({
  period,
  rows,
  agg,
  lang,
  exp,
  tariff,
  currency,
  kwp,
  monitoringStart,
  nowClock,
  provenance,
  onDrill,
}: Props) {
  const { t } = useTranslation();
  const translateTip = (key: TipKey, values?: { v?: string; n?: string }): string =>
    t(key, { v: values?.v ?? '', n: values?.n ?? '' });
  const fmt = useFormatter();

  const items: (BarItem & { drill: () => void })[] =
    period === 'year'
      ? groupByMonth(rows, lang).map((g) => {
          const a = aggregate(g.rows);
          const date = dayAnchor(g.first);
          const head = `${fmt.monthYear(date)}${a.today ? ` · ${t('history.tipPart')}` : ''}`;
          const tr = a.n === 0 ? [] : tipRows(translateTip, fmt, exp, tariff, currency, a, null);
          const firstData = g.rows.find(hasData) ?? g.rows[0]!;
          return {
            key: g.first,
            longLabel: fmt.monthLabel(date),
            shortLabel: fmt.number(g.month),
            major: true,
            today: a.today,
            kind: a.n === 0 ? 'empty' : 'data',
            value: a.prod,
            clear: a.clear,
            use: a.use,
            outage: a.outages.length > 0,
            tipHead: head,
            tipRows: tr,
            aria: [head, ...tr.map((r) => `${r[0]} ${r[1]}`)].join(' · '),
            ghost: 0,
            drill: () => onDrill('month', firstData.date),
          };
        })
      : rows.map((r) => {
          const date = dayAnchor(r.date);
          const c = calOf(lang, r.date);
          const head = `${fmt.longDate(date)}${r.today ? ` · ${t('history.tipPart')}` : ''}`;
          const missing = r.status === 'missing';
          const empty = !hasData(r) && !missing;
          const tr: [string, string, string?][] = missing
            ? [[t('history.tipMiss'), '']]
            : empty
              ? []
              : tipRows(translateTip, fmt, exp, tariff, currency, aggregate([r]), r);
          return {
            key: r.date,
            longLabel: period === 'week' ? fmt.dayShort(date) : fmt.number(c.d),
            shortLabel: fmt.number(c.d),
            major: period === 'week' || c.d === 1 || c.d % 5 === 0,
            today: r.today,
            kind: missing ? 'missing' : empty ? 'empty' : 'data',
            value: r.prod,
            clear: r.clear,
            use: r.use,
            outage: r.outages.length > 0,
            tipHead: head,
            tipRows: tr,
            aria: [head, ...tr.map((x) => `${x[0]} ${x[1]}`)].join(' · '),
            ghost: r.clear || kwp * 6.4,
            drill: () => onDrill('day', r.date),
          };
        });

  const lg = (cls: string, text: string, style?: React.CSSProperties) => (
    <div key={cls + text}>
      <span className={cls} style={style} />
      <span>{text}</span>
    </div>
  );
  let caption = '';
  if (period === 'year') caption = t('history.capYear');
  else if (agg.n) {
    caption = t('history.capAvg', {
      a: fmt.number(agg.prod / agg.n, 1),
      b: agg.best ? fmt.number(agg.best.prod, 1) : '—',
      c: agg.best ? fmt.longDate(dayAnchor(agg.best.date)) : '—',
    });
    if (exp)
      caption += t('history.capOutDays', { n: fmt.number(rows.filter((r) => r.outages.length).length) });
  }
  const lines: string[] = [caption];
  if (agg.missing.length) {
    lines.push(
      t('history.capMiss', {
        n: fmt.number(agg.missing.length),
        a: fmt.longDate(dayAnchor(agg.missing[0]!.date)),
        b: fmt.longDate(dayAnchor(agg.missing[agg.missing.length - 1]!.date)),
      }),
    );
  }
  if (exp && agg.before && monitoringStart) {
    lines.push(t('history.capPre', { d: fmt.fullDate(dayAnchor(monitoringStart)) }));
  }
  if (agg.today && period !== 'year') lines.push(t('history.capToday', { h: nowClock }));

  return (
    <>
      <div className="lg metric-legend">
        {lg('sw', t('history.lgProd'))}
        {!exp && lg('lnk', t('history.lgUse'))}
        {lg('ln', t('history.lgClear'))}
        {exp && period !== 'year' && lg('dot', t('history.lgOut'))}
        {exp && lg('hatch', t('history.lgNoData'))}
      </div>
      <BarChart
        items={items}
        showUse={!exp}
        dense={period === 'month'}
        provenance={provenance}
        onSelect={(i) => items[i]?.drill()}
      />
      <div className="cap">
        {lines.filter(Boolean).map((l, i) => (
          <span key={i}>
            {i > 0 && <br />}
            {l}
          </span>
        ))}
      </div>
    </>
  );
}
