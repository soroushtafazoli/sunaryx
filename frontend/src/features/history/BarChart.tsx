import { useId, useState } from 'react';
import { useFormatter } from '@/lib/useFormatter';
import { AnchoredChartTooltip } from '@/layout/AnchoredChartTooltip';
import type { TooltipRow } from '@/layout/ChartTooltip';
import { gridDivisions, niceMax } from './model';

export interface BarItem {
  key: string;
  /** Label under the bar on wide screens / on narrow ones. */
  longLabel: string;
  shortLabel: string;
  /** Labelled even in the dense month view (every 5th day). */
  major: boolean;
  today: boolean;
  /** missing = the cloud had no record (hatched bar); empty = outside the monitored period (no bar). */
  kind: 'data' | 'missing' | 'empty';
  value: number;
  clear: number;
  use: number;
  outage: boolean;
  tipHead: string;
  tipRows: TooltipRow[];
  aria: string;
  /** Height of the hatched bar for a missing day. */
  ghost: number;
}

interface Props {
  items: BarItem[];
  showUse: boolean;
  dense: boolean;
  unit?: string;
  color?: string;
  formatTick?(value: number): string;
  provenance?: string;
  onSelect(index: number): void;
}

/** Bars for the days of a week/month or the months of a year, with the clear-sky mark and the outage dot. */
export function BarChart({
  items,
  showUse,
  dense,
  unit = 'kWh',
  color,
  formatTick,
  provenance,
  onSelect,
}: Props) {
  const fmt = useFormatter();
  const id = useId();
  const [tip, setTip] = useState<{ i: number; anchor: HTMLElement } | null>(null);

  const highest = Math.max(0, ...items.map((i) => Math.max(i.value, i.clear, showUse ? i.use : 0)));
  const magnitude = highest > 0 ? Math.floor(Math.log10(highest)) : 0;
  const scale = highest > 0 && highest < 5 ? 10 ** (magnitude - 1) : 10 ** Math.max(0, magnitude - 2);
  const maximum = niceMax(Math.max(1, highest / scale));
  const yMax = maximum * scale;
  const dv = gridDivisions(maximum);
  const tickDigits = Math.max(0, -Math.floor(Math.log10(yMax / dv)));
  const h = (v: number) => `${((Math.max(0, v) / yMax) * 100).toFixed(2)}%`;

  const show = (btn: HTMLElement, i: number) => {
    setTip({ i, anchor: btn.querySelector<HTMLElement>('.f') ?? btn });
  };
  const hide = () => setTip(null);
  const t = tip ? items[tip.i] : undefined;

  return (
    <div
      className="tipwrap"
      onMouseLeave={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hide();
      }}
    >
      <div className="chart">
        {Array.from({ length: dv + 1 }, (_, k) => dv - k).map((i) => (
          <div
            key={i}
            className={i === 0 ? 'gl base' : 'gl'}
            style={{ bottom: `${((i / dv) * 100).toFixed(2)}%` }}
          >
            <span className="num">
              {i === 0 ? unit : (formatTick ?? ((v) => fmt.number(v, tickDigits)))((yMax * i) / dv)}
            </span>
            <i />
          </div>
        ))}
        <div className="cols">
          {items.map((it, i) =>
            it.kind === 'empty' ? (
              <div key={it.key} className="col empty" aria-hidden="true" />
            ) : (
              <button
                key={it.key}
                type="button"
                className={`col${it.today ? ' today' : ''}${it.kind === 'missing' ? ' miss' : ''}`}
                aria-label={it.aria}
                aria-describedby={tip?.i === i ? id : undefined}
                onMouseEnter={(e) => show(e.currentTarget, i)}
                onFocus={(e) => show(e.currentTarget, i)}
                onBlur={hide}
                onClick={() => onSelect(i)}
              >
                <div
                  className={`f${it.kind === 'data' && it.value === 0 ? ' zero' : ''}`}
                  style={{
                    height:
                      it.kind === 'missing' && it.ghost === 0
                        ? '12%'
                        : h(it.kind === 'missing' ? it.ghost : it.value),
                    backgroundColor: it.kind === 'data' ? color : undefined,
                  }}
                />
                {it.kind === 'data' && it.clear > 0 && <div className="cl" style={{ bottom: h(it.clear) }} />}
                {it.kind === 'data' && showUse && <div className="u" style={{ bottom: h(it.use) }} />}
                {it.outage && <div className="o" />}
              </button>
            ),
          )}
        </div>
      </div>
      <div className={`xl${dense ? ' dense' : ''}`} aria-hidden="true">
        {items.map((it) => (
          <span key={it.key} className={`${it.today ? 'b' : ''} ${it.major ? 'k5' : ''}`}>
            <em className="lf">{it.longLabel}</em>
            <em className="ls">{it.shortLabel}</em>
          </span>
        ))}
      </div>
      <AnchoredChartTooltip
        id={id}
        details={
          t && tip ? { anchor: tip.anchor, heading: t.tipHead, rows: t.tipRows, note: provenance } : null
        }
      />
    </div>
  );
}
