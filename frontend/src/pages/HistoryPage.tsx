import { CardIcon } from '@/layout/icons';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useScenarioId } from '@/api/demoScenarios';
import { USE_MOCKS } from '@/api/mode';
import { useEnergyDays, useFrames, useLive, useOutageLog, useSettings } from '@/api/queries';
import type { IsoDate } from '@/api/types';
import { downloadText, toCsv } from '@/features/history/csv';
import { DayChart } from '@/features/history/DayChart';
import { HeatCalendar } from '@/features/history/HeatCalendar';
import { Kpis } from '@/features/history/Kpis';
import { MetricBars } from '@/features/history/MetricBars';
import { METRICS } from '@/features/history/metrics';
import type { Metric } from '@/features/history/metrics';
import { MonthTable } from '@/features/history/MonthTable';
import { PeriodBars } from '@/features/history/PeriodBars';
import { PERIODS, aggregate, buildRows, calOf, hasData, periodBounds, step } from '@/features/history/model';
import type { Period } from '@/features/history/model';
import { PageHead } from '@/layout/PageHead';
import { DataNotice, QueryState } from '@/layout/QueryState';
import { addDays, dayAnchor, hourOfDay } from '@/lib/dates';
import { usePlantClock } from '@/lib/usePlantClock';
import { useFormatter } from '@/lib/useFormatter';
import { salesIncome } from '@/lib/sales';
import { useUi } from '@/settings/store';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isPeriod = (v: string | null): v is Period => PERIODS.includes(v as Period);
const isDate = (value: string | null): value is IsoDate => {
  if (!value || !ISO_DATE.test(value) || value.startsWith('0000')) return false;
  const parsed = dayAnchor(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** History & analytics: day / week / month / year, the sun calendar and the month-by-month table. */
export default function HistoryPage() {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const lang = useUi((s) => s.lang);
  const profile = useUi((s) => s.profile);
  const exp = profile === 'export-sale';
  const { date: today, hour, now } = usePlantClock();
  const scenario = useScenarioId();
  const [params, setParams] = useSearchParams();

  const periodParam = params.get('period');
  const period: Period = isPeriod(periodParam) ? periodParam : 'month';
  const dateParam = params.get('date');
  const anchor: IsoDate = isDate(dateParam) && dateParam <= today ? dateParam : today;

  const update = (next: { period?: Period; date?: IsoDate; metric?: Metric }) =>
    setParams(
      (prev) => {
        const q = new URLSearchParams(prev);
        q.set('period', next.period ?? period);
        const d = next.date ?? anchor;
        if (d === today) q.delete('date');
        else q.set('date', d);
        if (next.metric === 'production') q.delete('metric');
        else if (next.metric) q.set('metric', next.metric);
        return q;
      },
      { replace: true },
    );
  const go = (p: Period, date: IsoDate) => {
    update({ period: p, date });
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };

  const [yearFrom, yearTo] = periodBounds('year', anchor, lang);
  const [from, last] = periodBounds(period, anchor, lang);
  const rowFrom = from < yearFrom ? from : yearFrom;
  const rowTo = last > yearTo ? last : yearTo;
  const to = rowTo > today ? today : rowTo;
  const energy = useEnergyDays(rowFrom, to);
  const log = useOutageLog(rowFrom, to);
  const live = useLive();
  const settings = useSettings();

  const monitoringStart = energy.data?.monitoringStart ?? null;
  const kwp = live.data?.plant.peakPowerKw ?? (energy.data?.peakPowerKw || 5);
  const tariff = settings.data?.tariffPerKwh ?? live.data?.income?.pricePerKwh ?? null;
  const currencyCode = settings.data?.tariffCurrency || live.data?.income?.currency || null;
  const currency = currencyCode === 'IRT' ? t('common.toman') : currencyCode;
  const tariffConfirmed =
    settings.data?.tariffConfirmed ?? (live.data?.income ? !live.data.income.isApproximate : false);

  const snapshot = live.data?.observedAt.slice(0, 10) === today ? live.data : undefined;
  const todayUntil = snapshot ? hourOfDay(snapshot.observedAt) : null;
  const source = live.data?.source ?? settings.data?.dataSource;
  const simulated = USE_MOCKS || source === 'simulator';
  const provenance = simulated ? t('history.interaction.simulated') : undefined;
  const allRows = buildRows(
    rowFrom,
    rowTo,
    energy.data?.days ?? [],
    log.data?.outages ?? [],
    snapshot?.today ?? null,
    {
      lang,
      today,
      todayUntil,
      kwp,
      profile,
      monitoringStart,
      observedAt: USE_MOCKS ? now.getTime() : snapshot ? Date.parse(snapshot.observedAt) : undefined,
      outageCoverageStart: log.data?.coverageStart,
      ambiguousCounters: !simulated,
    },
  );
  const yearRows = allRows.filter((r) => r.date >= yearFrom && r.date <= yearTo);

  const periodRows = allRows.filter((r) => r.date >= from && r.date <= last);
  const agg = aggregate(periodRows);
  const dayRow = allRows.find((r) => r.date === anchor)!;
  const hasExport = USE_MOCKS || allRows.some((row) => row.sold !== null);
  const metrics = METRICS.filter(
    (item) =>
      item === 'production' ||
      (item === 'export' && hasExport) ||
      (item === 'income' && hasExport && (USE_MOCKS || (tariff !== null && currency !== null))) ||
      (item === 'outage' && (USE_MOCKS || (log.data?.outages.length ?? 0) > 0)),
  );
  const metric = metrics.find((item) => item === params.get('metric')) ?? 'production';
  const chartTitle =
    metric === 'production' && period !== 'day'
      ? t(period === 'year' ? 'history.tMonthly' : 'history.tDaily')
      : t(`history.metrics.${metric}`);
  const frames = useFrames(anchor, anchor === today, period === 'day' && metric === 'production');
  const readMetric = (row: typeof dayRow) => {
    if (metric === 'production') return hasData(row) ? row.prod : null;
    if (metric === 'outage') return row.outageHours;
    return metric === 'income' ? salesIncome(row.sold, tariff) : row.sold;
  };

  let title: string;
  const firstDate = dayAnchor(from);
  if (period === 'day') title = fmt.compactDate(firstDate);
  else if (period === 'week') title = fmt.weekRange(firstDate, dayAnchor(last));
  else if (period === 'month') title = fmt.monthYear(firstDate);
  else title = fmt.year(firstDate);

  const earliest =
    metric === 'outage'
      ? (log.data?.coverageStart ?? log.data?.outages.at(-1)?.start.slice(0, 10) ?? monitoringStart)
      : monitoringStart;
  const prevDisabled = earliest === null || addDays(from, -1) < earliest;
  const nextDisabled = last >= today;
  const cap = period[0]!.toUpperCase() + period.slice(1);
  const nowClock = fmt.clock(todayUntil ?? hour);

  const exportCsv = () => {
    const provenance = USE_MOCKS ? `synthetic-${scenario}-` : '';
    downloadText(
      `sunaryx-${provenance}${period}-${from}.csv`,
      toCsv(periodRows, USE_MOCKS ? scenario : undefined),
    );
  };

  return (
    <>
      <PageHead title={t('pages.history.title')} hidden />
      <div className="ph history-header">
        <div className="ph-l">
          <h2 className="pt num">
            <span className="history-value-enter" key={title}>
              {title}
            </span>
          </h2>
          <div className="navbtns">
            <button
              type="button"
              className="round prev"
              disabled={prevDisabled}
              aria-label={t(`history.prev${cap}` as 'history.prevDay')}
              onClick={() => update({ date: step(period, anchor, -1, lang) })}
            >
              <svg viewBox="0 0 14 14" aria-hidden="true">
                <path d="M5.5 3 L9.5 7 L5.5 11" />
              </svg>
            </button>
            <button
              type="button"
              className="round next"
              disabled={nextDisabled}
              aria-label={t(`history.next${cap}` as 'history.nextDay')}
              onClick={() =>
                update({
                  date: step(period, anchor, 1, lang) > today ? today : step(period, anchor, 1, lang),
                })
              }
            >
              <svg viewBox="0 0 14 14" aria-hidden="true">
                <path d="M8.5 3 L4.5 7 L8.5 11" />
              </svg>
            </button>
          </div>
        </div>
        <div className="ph-r">
          <div
            className="seg history-period"
            style={{ '--history-period': PERIODS.indexOf(period) } as CSSProperties}
            role="group"
            aria-label={t('history.aPeriod')}
          >
            {PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={p === period} onClick={() => update({ period: p })}>
                {t(`history.p${p[0]!.toUpperCase()}${p.slice(1)}` as 'history.pDay')}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn"
            onClick={exportCsv}
            disabled={!energy.data || !periodRows.length}
          >
            <svg className="ic" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M7 2 V9" />
              <path d="M4 6.5 L7 9.5 L10 6.5" />
              <path d="M2.5 12 H11.5" />
            </svg>
            <span>{t('history.csv')}</span>
          </button>
        </div>
      </div>

      <QueryState query={energy}>
        {() => (
          <>
            <DataNotice uncertain={log.isError || settings.isError || live.isError || !!live.data?.isStale} />
            <Kpis
              key={`${period}-${anchor}`}
              agg={agg}
              period={period}
              exp={exp}
              tariff={tariff}
              currency={currency}
              tariffConfirmed={tariffConfirmed}
              kwp={kwp}
            />
            {agg.today && <p className="data-notice">{t('history.partialModel', { h: nowClock })}</p>}
          </>
        )}
      </QueryState>
      <section className="card history-metric-card" aria-label={t('history.metricChart')}>
        <div className="card-h history-metric-head">
          <h2>
            <CardIcon name="chart" />
            <span className="history-value-enter" key={chartTitle}>
              {chartTitle}
            </span>
          </h2>
          {metrics.length > 1 && (
            <div className="history-metric-switch">
              <label htmlFor="history-metric">{t('history.metricSelect')}</label>
              <select
                id="history-metric"
                value={metric}
                onChange={(e) => {
                  const next = metrics.find((item) => item === e.target.value);
                  if (next) update({ metric: next });
                }}
              >
                {metrics.map((item) => (
                  <option key={item} value={item}>
                    {t(`history.metrics.${item}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="history-chart-enter" key={`${period}-${metric}`}>
          {metric === 'production' && period !== 'day' ? (
            energy.data && (
              <PeriodBars
                period={period}
                rows={periodRows}
                agg={agg}
                lang={lang}
                exp={exp}
                tariff={tariff}
                kwp={kwp}
                currency={currency}
                monitoringStart={monitoringStart}
                nowClock={nowClock}
                provenance={provenance}
                onDrill={go}
              />
            )
          ) : (
            <QueryState<unknown> query={metric === 'outage' ? log : energy}>
              {() => (
                <MetricBars
                  metric={metric}
                  period={period}
                  rows={periodRows}
                  read={readMetric}
                  lang={lang}
                  tariff={tariff}
                  currency={currency ?? ''}
                  tariffConfirmed={tariffConfirmed}
                  provenance={provenance}
                  onDrill={go}
                />
              )}
            </QueryState>
          )}
        </div>
        {period === 'day' && metric === 'production' && energy.data && (
          <div className="history-day-detail history-chart-enter" key={`${scenario}-${anchor}`}>
            <QueryState query={frames}>
              {(curve) => (
                <DayChart
                  row={dayRow}
                  frames={curve}
                  outages={dayRow.outages}
                  kwp={kwp}
                  profile={profile}
                  exp={exp}
                  today={today}
                  observedUntil={anchor === today ? (USE_MOCKS ? hour : hour + now.getSeconds() / 3600) : 24}
                  source={simulated ? 'simulated' : 'legacy'}
                />
              )}
            </QueryState>
          </div>
        )}
      </section>
      {energy.data && (
        <div className="row" style={{ marginTop: 24 }}>
          <HeatCalendar
            rows={yearRows}
            year={calOf(lang, yearFrom).y}
            lang={lang}
            exp={exp}
            selected={anchor}
            kwp={kwp}
            tariff={tariff}
            currency={currency}
            simulated={simulated}
            onPick={(d) => go('day', d)}
          />
          <MonthTable
            rows={yearRows}
            lang={lang}
            exp={exp}
            tariff={tariff}
            currency={currency}
            onPick={(d) => go('month', d)}
          />
        </div>
      )}
    </>
  );
}
