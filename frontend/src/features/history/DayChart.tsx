import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OutageRecord, TodayResponse } from '@/api/types';
import { useFormatter } from '@/lib/useFormatter';
import { dayAnchor } from '@/lib/dates';
import { sampleIndexAt } from '@/lib/timeline';
import { AnchoredChartTooltip } from '@/layout/AnchoredChartTooltip';
import type { TooltipRow } from '@/layout/ChartTooltip';
import { DAY_H, DAY_W, dayCurve, pctX, YKW, YSOC } from './dayCurve';
import type { Band } from './dayCurve';
import { dayTelemetry, selectTelemetry, telemetryValues } from './dayTelemetry';
import type { DayRow } from './model';
import type { IsoDate, PlantProfile } from '@/api/types';

interface Props {
  row: DayRow;
  frames: TodayResponse | undefined;
  outages: OutageRecord[];
  kwp: number;
  profile: PlantProfile;
  exp: boolean;
  today: IsoDate;
  observedUntil: number;
  source: 'simulated' | 'legacy';
}

const TICKS = [0, 3, 6, 9, 12, 15, 18, 21];

/** One day's power curve, with the battery charge, the clear-sky curve, the outage and the data gaps. */
export function DayChart({ row, frames, outages, kwp, profile, exp, today, observedUntil, source }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const hatch = useId();
  const tipId = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [inspection, setInspection] = useState<{ hour: number; pinned: boolean } | null>(null);
  const timeline = useMemo(
    () => dayTelemetry(frames, row.date, observedUntil),
    [frames, row.date, observedUntil],
  );
  const { samples, maxHour } = timeline;
  const ambiguous = source === 'legacy';
  const isToday = row.date === today;
  const curve = useMemo(
    () =>
      dayCurve(
        frames?.frames ?? [],
        frames?.gaps ?? [],
        {
          date: row.date,
          kwp,
          profile,
          outages,
          isToday,
          ambiguous,
        },
        timeline,
      ),
    [timeline, frames, row.date, kwp, profile, outages, isToday, ambiguous],
  );

  const legend = (cls: string, text: string, style?: React.CSSProperties) => (
    <div key={text}>
      <span className={cls} style={style} />
      <span>{text}</span>
    </div>
  );
  const head = (
    <div className="card-h" style={{ flexWrap: 'wrap', marginBottom: 28 }}>
      <h2>{t('history.tDay')}</h2>
      <div className="lg">
        {legend('sw', t('history.lgPower'))}
        {legend('ln', t('history.lgClearFull'))}
        {legend('lnk', t('history.lgSoc'), { borderColor: 'var(--batt)' })}
        {legend('sw', t(exp ? 'history.lgOutBand' : 'history.tipOut'), {
          background: 'color-mix(in srgb, var(--alert) 22%, transparent)',
          border: '1px solid var(--alert)',
        })}
        {legend('hatch', t('history.lgNoData'))}
      </div>
    </div>
  );

  if (!samples.length) {
    const msg =
      row.status === 'missing'
        ? 'noDataDay'
        : row.status === 'before'
          ? 'preDay'
          : row.status === 'future'
            ? 'futDay'
            : null;
    return (
      <>
        {head}
        <div className="nodata">{msg ? t(`history.${msg}`) : t('history.interaction.noFrames')}</div>
      </>
    );
  }

  const selected = inspection ? selectTelemetry(timeline, inspection.hour) : null;
  const sample = selected?.sample;
  const values = telemetryValues(sample?.frame, ambiguous);
  const model = selected && selected.hour <= maxHour ? curve.clearAt(sample?.h ?? selected.hour) : null;
  const isLoggedOutage = (hour: number) => curve.outages.some(({ s, e }) => hour >= s && hour < e);
  const out = selected && isLoggedOutage(selected.hour);
  const unit = (value: number | null) => (value === null ? t('common.noData') : `${fmt.number(value, 2)} kW`);
  function readingRows(reading: typeof values) {
    const batteryLabel = !reading.battery ? 'battery' : reading.battery < 0 ? 'discharge' : 'charge';
    return {
      solar: [t('history.lgPower'), unit(reading.solar), 'solar'],
      exported: [t('history.metrics.export'), unit(reading.export), 'grid'],
      imported:
        reading.import === null ? null : [t('history.interaction.import'), unit(reading.import), 'grid'],
      battery: [
        t(`history.interaction.${batteryLabel}`),
        unit(reading.battery === null ? null : Math.abs(reading.battery)),
        'battery',
      ],
      soc: [
        t('history.interaction.soc'),
        reading.soc === null ? t('common.noData') : fmt.percent(reading.soc),
        'battery',
      ],
      backup: [t('history.interaction.backup'), unit(reading.backup), 'w'],
      grid: [
        t('history.interaction.gridStatus'),
        t(`history.interaction.grid.${reading.grid}`),
        reading.grid === 'outage' ? 'w' : 'grid',
      ],
    } satisfies Record<string, TooltipRow | null>;
  }
  const quality = (selection: NonNullable<typeof selected>) =>
    [
      selection.sample
        ? t(`history.interaction.${source}`)
        : t(selection.hour > maxHour ? 'history.interaction.unobserved' : 'history.interaction.gap'),
      isLoggedOutage(selection.hour) && selection.sample?.frame.gridState !== 'outage'
        ? t('history.interaction.loggedOutage')
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const readings = readingRows(values);
  const rows: TooltipRow[] = [
    readings.solar,
    [t('history.interaction.model'), unit(model), 'model'],
    readings.exported,
    ...(readings.imported ? [readings.imported] : []),
    readings.battery,
    readings.soc,
    ...(values.grid === 'outage' || out ? [readings.backup] : []),
    readings.grid,
  ];
  const percentY = (y: number) => `${(y / DAY_H) * 100}%`;
  const markers = sample
    ? [
        { key: 'solar', value: values.solar, scale: YKW },
        { key: 'model', value: model, scale: YKW },
        { key: 'battery', value: values.soc, scale: YSOC },
        { key: 'w', value: exp ? values.backup : null, scale: YKW },
      ]
    : [];
  const pointerHour = (clientX: number) => {
    const box = plot.current?.getBoundingClientRect();
    return box?.width ? Math.min(24, Math.max(0, ((clientX - box.left) / box.width) * 24)) : 0;
  };
  const gridY = [1, 2, 3, 4, 5];
  const band = (b: Band, cls: string, key: string) => (
    <rect key={key} className={cls} x={b.s * 50} y={0} width={Math.max(0, b.e - b.s) * 50} height={DAY_H} />
  );
  const gapMinutes = Math.round(curve.gaps.reduce((total, { s, e }) => total + (e - s) * 60, 0));

  let caption = curve.peak
    ? t('history.capDay', {
        p: fmt.number(curve.peak.kw, 2),
        h: fmt.clock(curve.peak.hour),
        f: row.status === 'data' && kwp > 0 ? fmt.number(row.prod / kwp, 1) : '—',
      })
    : '';
  const span = curve.outages[0];
  if (span)
    caption += t('history.capDayOut', { r: fmt.range(span.s, span.e), d: fmt.duration(span.e - span.s) });
  if (gapMinutes > 0) caption += t('history.capDayGap', { m: fmt.number(gapMinutes) });
  if (isToday && curve.nowHour !== null) {
    caption += ` · ${t('history.capToday', { h: fmt.clock(curve.nowHour) })}`;
  }

  return (
    <>
      {head}
      <div
        className="dayc"
        ref={plot}
        role="button"
        tabIndex={0}
        aria-label={t('history.interaction.inspect')}
        aria-pressed={!!inspection?.pinned}
        aria-describedby={inspection ? tipId : undefined}
        onPointerMove={(event) => {
          if (event.pointerType === 'touch' || inspection?.pinned) return;
          setInspection({ hour: pointerHour(event.clientX), pinned: false });
        }}
        onPointerLeave={() => {
          if (!inspection?.pinned) setInspection(null);
        }}
        onClick={(event) => {
          if (inspection?.pinned) setInspection(null);
          else setInspection({ hour: pointerHour(event.clientX), pinned: true });
        }}
        onFocus={(event) => {
          if (!inspection && event.currentTarget.matches(':focus-visible'))
            setInspection({ hour: samples[0]!.h, pinned: false });
        }}
        onBlur={() => {
          if (!inspection?.pinned) setInspection(null);
        }}
        onKeyDown={(event) => {
          const key = event.key;
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(key)) return;
          event.preventDefault();
          if (key === 'Escape') {
            setInspection(null);
            return;
          }
          const index = sampleIndexAt(samples, selected?.hour ?? -1);
          if (key === 'Enter' || key === ' ') {
            if (inspection?.pinned) setInspection(null);
            else setInspection({ hour: selected?.hour ?? samples[0]!.h, pinned: true });
            return;
          }
          const next =
            key === 'Home'
              ? 0
              : key === 'End'
                ? samples.length - 1
                : Math.max(0, Math.min(samples.length - 1, index + (key === 'ArrowRight' ? 1 : -1)));
          setInspection({ hour: samples[next]!.h, pinned: !!inspection?.pinned });
        }}
      >
        <svg
          viewBox={`0 0 ${DAY_W} ${DAY_H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t('history.tDay')}
        >
          <defs>
            <pattern
              id={hatch}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="1.5" height="6" fill="var(--muted)" opacity=".5" />
            </pattern>
          </defs>
          {gridY.map((v) => (
            <path key={v} className="d-grid" d={`M 0 ${DAY_H - v * 40} L ${DAY_W} ${DAY_H - v * 40}`} />
          ))}
          {curve.outages.map((b, i) => band(b, 'd-out', `o${i}`))}
          {curve.gaps.map((b, i) => (
            <rect
              key={`g${i}`}
              className="d-gap"
              fill={`url(#${hatch})`}
              x={b.s * 50}
              y={0}
              width={Math.max(0, b.e - b.s) * 50}
              height={DAY_H}
            />
          ))}
          <path className="d-area" d={curve.area} />
          <path className="d-clear" d={curve.clear} />
          {exp && <path className="d-load" d={curve.load} />}
          <path className="d-soc" d={curve.soc} />
          <path className="d-base" d={`M 0 ${DAY_H} L ${DAY_W} ${DAY_H}`} />
        </svg>
        {[1, 3, 5].map((v) => (
          <span
            key={v}
            className="ylab l num"
            style={{ top: `calc(${((DAY_H - v * 40) / DAY_H) * 100}% - 18px)` }}
          >
            {fmt.number(v)} kW
          </span>
        ))}
        <span
          className="ylab r num"
          style={{ top: `calc(${((DAY_H - 200) / DAY_H) * 100}% - 18px)`, color: 'var(--batt)' }}
        >
          {fmt.percent(100)}
        </span>
        {isToday && curve.nowHour !== null && (
          <div className="nowline" style={{ left: `${pctX(curve.nowHour).toFixed(2)}%` }}>
            <span className="num">{fmt.clock(curve.nowHour)}</span>
          </div>
        )}
        {selected && (
          <div className="history-crosshair" style={{ left: `${pctX(selected.hour)}%` }} aria-hidden="true" />
        )}
        {markers.map(
          ({ key, value, scale }) =>
            value !== null && (
              <i
                key={key}
                className="history-point"
                data-tone={key}
                style={{ left: `${pctX(sample!.h)}%`, top: percentY(scale(value)) }}
              />
            ),
        )}
      </div>
      <div className="dticks num">
        {TICKS.map((h) => (
          <span key={h}>{fmt.clock(h)}</span>
        ))}
      </div>
      <div className="cap">{caption}</div>
      <AnchoredChartTooltip
        id={tipId}
        details={
          plot.current && inspection && selected
            ? {
                anchor: plot.current,
                inside: true,
                fraction: selected.hour / 24,
                heading: `${fmt.fullDate(dayAnchor(row.date))} · ${fmt.clock(sample?.h ?? selected.hour)}`,
                rows,
                note: quality(selected),
              }
            : null
        }
      />
    </>
  );
}
