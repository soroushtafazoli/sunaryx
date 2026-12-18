import { useTranslation } from 'react-i18next';
import { dayAnchor } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import type { Lang } from '@/settings/types';
import type { IsoDate } from '@/api/types';
import { aggregate, groupByMonth, hasData, selfSufficiencyPct } from './model';
import type { DayRow } from './model';

interface Props {
  rows: DayRow[];
  lang: Lang;
  exp: boolean;
  tariff: number | null;
  currency: string | null;
  onPick(date: IsoDate): void;
}

/** Month-by-month totals of the year, newest first. A month is marked partial when some of its days have no data. */
export function MonthTable({ rows, lang, exp, tariff, currency, onPick }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const head = exp
    ? (['thMonth', 'thProd', 'thSold', 'thInc', 'thOut', 'thBatt', 'thModel'] as const)
    : (['thMonth', 'thProd', 'thUse', 'thExp', 'thImp', 'thSS', 'thModel'] as const);
  const labels = head.map((k) => t(`history.${k}`, { currency: currency ?? '—' }));
  const cols = exp ? 'minmax(0,1.5fr) repeat(6,minmax(0,1fr))' : 'minmax(0,1.7fr) repeat(6,minmax(0,1fr))';

  let anyPart = false;
  const body = groupByMonth(rows, lang)
    .reverse()
    .flatMap((g) => {
      const elapsed = g.rows.filter((r) => r.status !== 'future');
      const a = aggregate(elapsed);
      if (!a.n) return [];
      const part = a.n < elapsed.length;
      anyPart ||= part;
      const date = dayAnchor(g.first);
      const name = a.today ? t('history.sofar', { m: fmt.monthName(date) }) : fmt.monthName(date);
      const model = a.clear > 0 ? fmt.percent((a.prod / a.clear) * 100) : '—';
      const cells = exp
        ? [
            fmt.number(a.prod, 0),
            a.sold === null ? '—' : fmt.number(a.sold, 0),
            tariff === null || a.sold === null || !currency ? '—' : fmt.moneyShort(a.sold * tariff),
            a.outages.length ? (
              <>
                {t('history.outCnt', { n: fmt.number(a.outages.length) })}{' '}
                <span className="m">{fmt.durationMinutes(a.outageMinutes)}</span>
              </>
            ) : (
              '—'
            ),
            fmt.number(a.fromBatteryKwh, 1),
            model,
          ]
        : [
            fmt.number(a.prod, 0),
            fmt.number(a.use, 0),
            a.sold === null ? '—' : fmt.number(a.sold, 0),
            fmt.number(a.imp, 0),
            fmt.percent(selfSufficiencyPct(a)),
            model,
          ];
      const first = elapsed.find(hasData) ?? elapsed[0]!;
      return [{ key: g.first, name, cells, part, date: first.date }];
    });

  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2>{t('history.tblTitle')}</h2>
      <div className="tbl-wrap">
        <div className="tbl" role="table">
          <div className="tr th" role="row" style={{ gridTemplateColumns: cols }}>
            {labels.map((label) => (
              <span key={label} role="columnheader">
                {label}
              </span>
            ))}
          </div>
          {body.map((r) => (
            <div
              key={r.key}
              className={`tr mrow${r.part ? ' part' : ''}`}
              role="row"
              tabIndex={0}
              style={{ gridTemplateColumns: cols }}
              onClick={() => onPick(r.date)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onPick(r.date);
                }
              }}
            >
              <span role="rowheader">{r.name}</span>
              {r.cells.map((c, i) => (
                <span key={i} role="cell" className="num">
                  <span className="month-field" aria-hidden="true">
                    {labels[i + 1]}
                  </span>
                  {c}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="cap" style={{ margin: 0 }}>
        {exp
          ? tariff === null || !currency
            ? null
            : t('history.metricRate', { value: fmt.rate(tariff), currency })
          : t('history.tblCapSelf')}
        {anyPart && (
          <>
            <br />
            {t('history.tblPart')}
          </>
        )}
      </div>
    </section>
  );
}
