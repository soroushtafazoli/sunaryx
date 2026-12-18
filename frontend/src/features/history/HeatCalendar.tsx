import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dayAnchor } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import type { Lang } from '@/settings/types';
import type { IsoDate } from '@/api/types';
import { salesIncome } from '@/lib/sales';
import { AnchoredChartTooltip } from '@/layout/AnchoredChartTooltip';
import type { TooltipRow } from '@/layout/ChartTooltip';
import { calOf, groupByMonth, hasData, heatLevel } from './model';
import type { DayRow } from './model';

interface Props {
  /** Every day of the calendar year, in order. */
  rows: DayRow[];
  year: number;
  lang: Lang;
  exp: boolean;
  selected: IsoDate;
  kwp: number;
  tariff: number | null;
  currency: string | null;
  simulated: boolean;
  onPick(date: IsoDate): void;
}

const SCALE = [0.18, 0.38, 0.58, 0.78, 1];

/** One row per month, one square per day: darker = more energy. */
export function HeatCalendar({
  rows,
  year,
  lang,
  exp,
  selected,
  kwp,
  tariff,
  currency,
  simulated,
  onPick,
}: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const groups = groupByMonth(rows, lang);
  const tipId = useId();
  const grid = useRef<HTMLDivElement>(null);
  const touch = useRef<IsoDate | null>(null);
  const pointer = useRef('');
  const [focusDate, setFocusDate] = useState<IsoDate | null>(null);
  const [tip, setTip] = useState<{ date: IsoDate; anchor: HTMLElement } | null>(null);
  const hovered = rows.find((row) => row.date === tip?.date);
  useEffect(() => {
    if (!tip) return;
    const dismiss = (event: PointerEvent) => {
      if (!grid.current?.contains(event.target as Node)) {
        touch.current = null;
        setTip(null);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [tip]);

  let ytd = 0;
  let best: DayRow | null = null;
  for (const r of rows) {
    if (!hasData(r)) continue;
    ytd += r.prod;
    if (!r.today && (!best || r.prod > best.prod)) best = r;
  }
  const heading = (r: DayRow) => fmt.fullDate(dayAnchor(r.date));
  const state = (r: DayRow) =>
    r.status !== 'data' ? r.status : r.today ? 'partial' : r.prod === 0 ? 'zero' : 'data';
  const availability = (r: DayRow) => t(`history.interaction.calendar.${state(r)}`);
  const energy = (value: number | null) =>
    value === null ? t('common.noData') : `${fmt.number(value, 1)} kWh`;
  const label = (r: DayRow) =>
    [heading(r), availability(r), hasData(r) ? energy(r.prod) : null].filter(Boolean).join(' · ');
  const details: TooltipRow[] = [];
  if (hovered) {
    if (hasData(hovered)) details.push([t('history.kProd'), energy(hovered.prod), 'solar']);
    if (hasData(hovered) || hovered.sold !== null)
      details.push([t('history.metrics.export'), energy(hovered.sold), 'grid']);
    const income = salesIncome(hovered.sold, tariff);
    if (income !== null && currency) details.push([t('history.kInc'), `${fmt.income(income)} ${currency}`]);
    if (hasData(hovered) && kwp > 0)
      details.push([t('history.kYield'), `${fmt.number(hovered.prod / kwp, 2)} ${t('history.kwhkwp')}`]);
    if (hasData(hovered) && hovered.clear > 0.2)
      details.push([t('history.tipModel'), fmt.percent((hovered.prod / hovered.clear) * 100), 'model']);
    if (hovered.outageHours !== null)
      details.push([
        t('history.kOut'),
        `${t('history.outCnt', { n: fmt.number(hovered.outages.length) })} · ${fmt.durationMinutes(hovered.outageHours * 60)}`,
        hovered.outages.length ? 'w' : undefined,
      ]);
  }
  const tabbable = focusDate && rows.some((row) => row.date === focusDate) ? focusDate : selected;
  const open = (date: IsoDate, anchor: HTMLElement) => setTip({ date, anchor });

  return (
    <section className="card rise" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card-h" style={{ margin: 0, flexWrap: 'wrap' }}>
        <h2>
          {t('history.calTitle', {
            y: new Intl.NumberFormat(fmt.lang === 'fa' ? 'fa-IR' : 'en-US', { useGrouping: false }).format(
              year,
            ),
          })}
        </h2>
        <span>{t('history.calHint')}</span>
      </div>
      <div className="heat">
        <div className="heat-m" aria-hidden="true">
          {groups.map((g) => (
            <span key={g.first}>{fmt.monthLabel(dayAnchor(g.first))}</span>
          ))}
        </div>
        <div
          className="heat-g"
          ref={grid}
          role="group"
          aria-label={t('history.calAria')}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch' && !touch.current) setTip(null);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              touch.current = null;
              setTip(null);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              touch.current = null;
              setTip(null);
              return;
            }
            const horizontal = lang === 'fa' ? -1 : 1;
            const offset = { ArrowLeft: -horizontal, ArrowRight: horizontal, ArrowUp: -31, ArrowDown: 31 }[
              event.key
            ];
            const cell = event.target as HTMLButtonElement;
            if (offset === undefined || !cell.dataset.cell) return;
            event.preventDefault();
            let next = Number(cell.dataset.cell) + offset;
            while (next >= 0 && next < groups.length * 31) {
              const target = grid.current?.querySelector<HTMLButtonElement>(`[data-cell="${next}"]`);
              if (target) {
                target.focus();
                break;
              }
              next += offset > 0 ? 1 : -1;
            }
          }}
        >
          {groups.map((g, month) =>
            Array.from({ length: 31 }, (_, i) => {
              const r = g.rows.find((x) => calOf(lang, x.date).d === i + 1);
              const k = `${g.first}-${i}`;
              if (!r) return <span key={k} className="x" />;
              return (
                <button
                  key={k}
                  type="button"
                  data-cell={month * 31 + i}
                  data-date={r.date}
                  data-state={state(r)}
                  style={
                    hasData(r)
                      ? {
                          backgroundColor: `color-mix(in srgb, var(--solar) ${heatLevel(r.prod) * 100}%, transparent)`,
                        }
                      : undefined
                  }
                  aria-current={r.date === selected ? 'date' : undefined}
                  tabIndex={r.date === tabbable ? 0 : -1}
                  aria-label={label(r)}
                  aria-describedby={r.date === tip?.date ? tipId : undefined}
                  onPointerDown={(event) => {
                    pointer.current = event.pointerType;
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'touch') {
                      touch.current = null;
                      open(r.date, event.currentTarget);
                    }
                  }}
                  onFocus={(event) => {
                    setFocusDate(r.date);
                    open(r.date, event.currentTarget);
                  }}
                  onClick={(event) => {
                    const tapped = event.detail !== 0 && pointer.current === 'touch';
                    if (tapped && touch.current !== r.date) {
                      touch.current = r.date;
                      open(r.date, event.currentTarget);
                      return;
                    }
                    if (!hasData(r)) {
                      open(r.date, event.currentTarget);
                      return;
                    }
                    touch.current = null;
                    setTip(null);
                    onPick(r.date);
                  }}
                />
              );
            }),
          )}
        </div>
      </div>
      <AnchoredChartTooltip
        id={tipId}
        details={
          hovered && tip
            ? {
                anchor: tip.anchor,
                heading: heading(hovered),
                rows: details,
                note: [
                  availability(hovered),
                  simulated && (hasData(hovered) || details.length)
                    ? t('history.interaction.simulated')
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · '),
              }
            : null
        }
      />
      <div className="heat-foot">
        <div className="scale" aria-hidden="true">
          <span>{t('history.less')}</span>
          {SCALE.map((o) => (
            <i key={o} style={{ opacity: o }} />
          ))}
          <span>{t('history.more')}</span>
          <span style={{ marginInlineStart: 10 }} />
          <i
            className="nod"
            style={{
              background: 'repeating-linear-gradient(135deg,var(--muted) 0 1.5px,transparent 1.5px 4px)',
              opacity: 0.55,
            }}
          />
          <span>{t('history.noData')}</span>
          {exp && (
            <>
              <i style={{ background: 'var(--line)', opacity: 0.3, marginInlineStart: 10 }} />
              <span>{t('history.preMon')}</span>
            </>
          )}
        </div>
        {best && (
          <span>
            <b>{t('history.calFootA', { v: fmt.number(ytd / 1000, 2) })}</b>{' '}
            {t('history.calFootB', { b: fmt.number(best.prod, 1), d: fmt.longDate(dayAnchor(best.date)) })}
          </span>
        )}
      </div>
    </section>
  );
}
