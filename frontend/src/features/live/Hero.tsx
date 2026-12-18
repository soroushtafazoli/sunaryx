import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { dayAnchor, isoAt } from '@/lib/dates';
import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import { ChartTooltip, ChartTooltipRow } from '@/layout/ChartTooltip';
import { gridChip } from './derive';
import type { LiveView } from './useLiveView';
import type { Now } from './model';
import { chartReading, continuation, HERO_SERIES, historicalPath, historicalPower } from './heroSeries';
import type { HeroSeries } from './heroSeries';
import { Approx } from './Approx';

const X = (h: number) => (h * 50).toFixed(1);
const tooltipTones = {
  production: 'solar',
  clear: 'model',
  continuation: 'solar',
  export: 'grid',
  battery: 'battery',
  backup: 'w',
} satisfies Record<HeroSeries, string>;

interface Props {
  view: LiveView;
  now: Now;
  hour: number;
}

/** Production drawn along the sun's path: the hero of the live page. */
export function Hero({ view, now, hour }: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const { model: m, profile } = view;
  const exp = profile === 'export-sale';
  const [disabled, setDisabled] = useState<HeroSeries[]>(['export', 'battery']);
  const [inspection, setInspection] = useState<number | null>(null);
  const { SR, SS } = m;
  const NL = 24 - (SS - SR);
  const clamped = Math.min(24, Math.max(0, hour));
  const points = m.pts.filter((p) => p.h <= clamped + 1e-9);
  const trustedZeros = m.simulated || view.live.source === 'simulator';
  const series = HERO_SERIES.filter(
    (key) => key !== 'backup' || points.some((p) => historicalPower(key, p, trustedZeros) !== null),
  );
  const enabled = series.filter((key) => !disabled.includes(key));
  const historical = enabled.filter((key) => key !== 'clear' && key !== 'continuation');
  const visiblePower = points.flatMap((point) =>
    historical.map((key) => historicalPower(key, point, trustedZeros) ?? 0),
  );
  const deepest = Math.min(0, ...visiblePower);
  const horizon = deepest < -0.02 ? 208 : 230;
  const k = Math.min(
    42,
    (horizon - 12) / Math.max(m.KWP, ...visiblePower, 0.1),
    deepest < 0 ? (289 - horizon) / -deepest : Infinity,
  );
  const y = (kw: number) => (horizon - kw * k).toFixed(1);
  const nightY = (h: number) =>
    horizon + 40 * Math.sin(Math.PI * (h >= SS ? (h - SS) / NL : (h + 24 - SS) / NL));
  const forecastAt = (h: number) => continuation(m, now, view.demoWeather, h);
  const label = (key: HeroSeries) => {
    if (key === 'production') return t('live.legend.prod');
    if (key === 'continuation')
      return t(view.simulated ? 'live.legend.simContinuation' : 'live.legend.forecast');
    return t(`live.legend.${key}`);
  };

  // draw-in of today's curve, once
  const reveal = useRef<SVGRectElement>(null);
  useEffect(() => {
    const el = reveal.current;
    if (!el) return;
    if (
      typeof requestAnimationFrame === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      el.setAttribute('width', '1200');
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const grow = (ts: number) => {
      const q = Math.min(1, Math.max(0, (ts - t0) / 1400));
      el.setAttribute('width', String(1200 * (1 - Math.pow(1 - q, 3))));
      if (q < 1) raf = requestAnimationFrame(grow);
    };
    raf = requestAnimationFrame(grow);
    return () => cancelAnimationFrame(raf);
  }, []);

  const hours = Array.from({ length: 289 }, (_, i) => i / 12);
  const line = (samples: number[], ordinate: (h: number) => string) =>
    samples.map((h, i) => `${i ? 'L' : 'M'} ${X(h)} ${ordinate(h)}`).join(' ');
  const daylight = hours.filter((h) => h >= SR - 0.09 && h <= SS + 0.09);
  const runs = historical.map((key) => ({
    key,
    runs: historicalPath(m, points, key, trustedZeros, X, y),
  }));
  const production = runs.find((run) => run.key === 'production')?.runs ?? [];
  const area = production
    .filter((run) => run.length > 1)
    .map(
      (run) => `M ${run.join(' L ')} L ${run.at(-1)!.split(' ')[0]} ${horizon} H ${run[0]!.split(' ')[0]} Z`,
    )
    .join(' ');

  const inspectHour = Math.min(inspection ?? clamped, 24 - 1 / 12);
  const reading = chartReading(m, inspectHour, clamped);
  const moveInspection = (event: KeyboardEvent) => {
    const shifts: Record<string, number> = {
      ArrowRight: 1 / 12,
      ArrowLeft: -1 / 12,
      ArrowUp: 1 / 12,
      ArrowDown: -1 / 12,
      PageUp: 1,
      PageDown: -1,
    };
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? 24 - 1 / 12 : inspectHour + (shifts[event.key] ?? NaN);
    if (!Number.isFinite(next)) return;
    event.preventDefault();
    setInspection(Math.min(24 - 1 / 12, Math.max(0, next)));
  };
  const rng = (a: number, b: number) => fmt.range(a, b);

  // bands behind the chart: outages (dashed while still ahead) and data gaps that have already happened
  const bands: { key: string; a: number; b: number; cls: string; label: string }[] = [];
  for (const sp of m.spans) {
    if (sp.s > clamped) continue;
    const end = sp.e ?? clamped;
    if (clamped < sp.s) continue;
    bands.push({
      key: `o${sp.s}`,
      a: sp.s,
      b: Math.min(end, clamped),
      cls: 'out',
      label: sp.e === null || sp.e > clamped ? `${fmt.clock(sp.s)}…` : rng(sp.s, sp.e),
    });
  }
  if (
    view.sched &&
    clamped < view.sched.s &&
    !m.spans.some((s) => s.s <= clamped && s.s >= view.sched!.s - 0.75)
  ) {
    bands.push({
      key: 'sched',
      a: view.sched.s,
      b: Math.min(24, view.sched.e),
      cls: 'out sched',
      label: t('live.legend.planned', { r: fmt.outageRange(view.sched.s, view.sched.e) }),
    });
  }
  for (const [a, b] of m.gaps)
    if (clamped >= a)
      bands.push({ key: `g${a}`, a, b: Math.min(b, clamped), cls: 'gap', label: t('live.legend.gap') });

  const sunUp = clamped > SR && clamped < SS;
  const sunY = sunUp ? Number(y(m.clear.sunAt(clamped))) : nightY(clamped >= 24 ? 23.999 : clamped);
  const left = `${((clamped / 24) * 100).toFixed(2)}%`;

  const producing = now.pv > 0.05;
  const capacityPercent = m.KWP > 0 ? (now.pv / m.KWP) * 100 : 0;
  const gapRange = m.gaps.find(([a, b]) => clamped >= a && clamped < b);
  let state = producing
    ? t('live.state.producing', { p: fmt.number(Math.round(capacityPercent)) })
    : clamped < SR
      ? t('live.state.waiting')
      : t('live.state.sunDown');
  if (now.gap)
    state = gapRange ? t('live.state.gap', { r: rng(gapRange[0], clamped) }) : t('live.flow.noData');
  else if (now.outage && producing) state = t('live.state.outSolar');

  const chip = exp ? gridChip(now) : null;
  const chipText = chip
    ? chip.s === 'sell' || chip.s === 'buy'
      ? t(`live.chip.${chip.s}`, { v: fmt.number(chip.kw, 2) })
      : t(`live.chip.${chip.s}`)
    : '';

  const dayLabel = clamped < SR || clamped >= SS ? t('live.sunriseIn') : t('live.daylightLeft');
  const dayValue =
    clamped < SR
      ? fmt.duration(SR - clamped)
      : clamped >= SS
        ? fmt.duration(24 - clamped + SR)
        : fmt.duration(SS - clamped);

  return (
    <section className="hero rise" aria-label={t('live.hero')}>
      <div className="stars" />
      <div className="hero-top">
        <div className="hero-main">
          <div className="hero-date">
            <span>{fmt.longDate(dayAnchor(view.today))}</span> ·{' '}
            <span className="num">{fmt.clock(clamped)}</span>
          </div>
          <div className="hero-now">
            {!now.gap && (
              <svg className="capacity-gauge" viewBox="0 0 80 80" aria-hidden="true">
                <circle
                  cx="40"
                  cy="40"
                  r="36"
                  fill="none"
                  stroke="var(--hero-muted)"
                  opacity=".55"
                  strokeWidth="5"
                  strokeDasharray="1 3.04"
                />
                <circle
                  cx="40"
                  cy="40"
                  r="36"
                  pathLength="100"
                  fill="none"
                  stroke="var(--solar)"
                  strokeWidth="6"
                  strokeDasharray={Math.max(0, Math.min(100, capacityPercent)) + ' 100'}
                  transform="rotate(-90 40 40)"
                />
                {sunUp ? (
                  <>
                    <circle cx="40" cy="40" r="10" fill="var(--solar)" />
                    {Array.from({ length: 12 }, (_, i) => (
                      <path
                        key={i}
                        d="M40 20v5"
                        stroke="var(--solar)"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        transform={'rotate(' + i * 30 + ' 40 40)'}
                      />
                    ))}
                  </>
                ) : (
                  <path d="M46 22a18 18 0 1 0 12 27A20 20 0 0 1 46 22" fill="var(--hero-ink)" />
                )}
              </svg>
            )}
            <span className="v num">{now.gap ? '—' : fmt.number(now.pv, 2)}</span>
            <span className="u">kW</span>
          </div>
          <div className="hero-state">{state}</div>
          {chip && (
            <div className="gchip" data-s={chip.s}>
              <i />
              <span>{chipText}</span>
            </div>
          )}
        </div>
        <div className="hero-stats">
          <div>
            <span className="k">{t('live.producedToday')}</span>
            <span className="v num">
              <span>{fmt.number(now.ePv, 1)}</span> <small>kWh</small>
            </span>
          </div>
          {exp && (
            <div>
              <span className="k">
                <span>{t('live.incomeToday')}</span> <Approx confirmed={view.tariffConfirmed} />
              </span>
              <span className="v num">
                <span>{view.tariff === null ? '—' : fmt.income(now.eExp * view.tariff)}</span>{' '}
                <small>{fmt.currency}</small>
              </span>
            </div>
          )}
          <div>
            <span className="k">{t('live.vsClear')}</span>
            <span className="v num">
              {!now.gap && now.eClear > 0.2 ? fmt.percent((now.ePv / now.eClear) * 100) : '—'}
            </span>
          </div>
          <div>
            <span className="k">{dayLabel}</span>
            <span className="v num">{dayValue}</span>
          </div>
        </div>
      </div>

      <div className="sky" style={{ '--horizon': `${horizon / 3}%` } as React.CSSProperties}>
        <div className="bands">
          {bands.map((b) => (
            <div
              key={b.key}
              className={`band ${b.cls}`}
              style={{
                left: `${((b.a / 24) * 100).toFixed(3)}%`,
                width: `${(((b.b - b.a) / 24) * 100).toFixed(3)}%`,
              }}
            >
              <span>{b.label}</span>
            </div>
          ))}
        </div>
        <svg viewBox="0 0 1200 300" preserveAspectRatio="none" role="img" aria-label={t('live.sky')}>
          <defs>
            <linearGradient id="production-gold" x2="0%" y2="100%">
              <stop stopColor="var(--sun)" />
              <stop offset="1" stopColor="var(--solar)" stopOpacity=".16" />
            </linearGradient>
            <clipPath id="clipReveal">
              <rect ref={reveal} className="reveal" x="0" y="0" width="0" height="300" />
            </clipPath>
          </defs>
          <path
            className="p-night"
            d={line(
              hours.filter((h) => h <= SR),
              (h) => nightY(h).toFixed(1),
            )}
          />
          <path
            className="p-night"
            d={line(
              hours.filter((h) => h >= SS),
              (h) => nightY(h).toFixed(1),
            )}
          />
          <path className="p-horizon" d={`M 0 ${horizon} H 1200`} />
          <g clipPath="url(#clipReveal)">
            {area && <path className="p-area" d={area} />}
            {runs.map(({ key, runs }) => (
              <path
                key={key}
                className={`p-series p-${key}`}
                data-series={key}
                d={runs
                  .map((run) => `M ${run.join(' L ')}${run.length === 1 ? ` L ${run[0]}` : ''}`)
                  .join(' ')}
              />
            ))}
          </g>
          {enabled.includes('clear') && (
            <path className="p-clear" data-series="clear" d={line(daylight, (h) => y(m.clear.at(h)))} />
          )}
          {enabled.includes('continuation') && (
            <path
              className="p-fc"
              data-series="continuation"
              d={line(
                daylight.filter((h) => h >= clamped),
                (h) => y(forecastAt(h)),
              )}
            />
          )}
        </svg>
        <div className="sun-line" style={{ left }} />
        <div
          className={`sun${sunUp ? '' : ' down'}`}
          style={{ left, top: `${((sunY / 300) * 100).toFixed(2)}%` }}
        />
        <div className="sky-lbl" style={{ left: `${((SR / 24) * 100).toFixed(2)}%` }}>
          {t('live.sunrise', { t: fmt.clock(SR) })}
        </div>
        <div className="sky-lbl" style={{ left: `${((SS / 24) * 100).toFixed(2)}%` }}>
          {t('live.sunset', { t: fmt.clock(SS) })}
        </div>
        <span className="sky-zero">{fmt.number(0)} kW</span>
        <div
          className="sky-inspect"
          role="slider"
          tabIndex={0}
          aria-label={t('live.legend.inspect')}
          aria-valuemin={0}
          aria-valuemax={1435}
          aria-valuenow={Math.round(inspectHour * 60)}
          aria-valuetext={fmt.clock(inspectHour)}
          aria-describedby={inspection === null ? undefined : 'sky-reading'}
          onKeyDown={moveInspection}
          onFocus={() => setInspection(inspectHour)}
          onBlur={() => setInspection(null)}
          onPointerLeave={() => setInspection(null)}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const step = Math.round(((event.clientX - rect.left) / rect.width) * 288);
            setInspection(Math.max(0, Math.min(287, step)) / 12);
          }}
        />
        {inspection !== null && (
          <>
            <div className="inspect-line" style={{ left: `${(inspectHour / 24) * 100}%` }} />
            <ChartTooltip
              id="sky-reading"
              className="sky-reading"
              data-side={inspectHour > 12 ? 'left' : 'right'}
              dir={fmt.lang === 'fa' ? 'rtl' : 'ltr'}
            >
              <time className="chart-tooltip-heading" dateTime={isoAt(view.today, inspectHour)}>
                {fmt.shortDate(dayAnchor(view.today))} · {fmt.clock(inspectHour)}
              </time>
              {reading && reading.h < inspectHour - 0.001 && (
                <small>{t('live.legend.sampleAt', { time: fmt.clock(reading.h) })}</small>
              )}
              {enabled.map((key) => {
                const value =
                  key === 'clear'
                    ? m.clear.at(inspectHour)
                    : key === 'continuation'
                      ? inspectHour > clamped && inspectHour < SS && inspectHour >= SR
                        ? forecastAt(inspectHour)
                        : null
                      : reading
                        ? historicalPower(key, reading, trustedZeros)
                        : null;
                const power =
                  value === null
                    ? '—'
                    : `${key === 'battery' && value > 0 ? '+' : ''}${fmt.number(value, 2)} kW`;
                return (
                  <ChartTooltipRow key={key} label={label(key)} value={power} tone={tooltipTones[key]} />
                );
              })}
              {enabled.includes('battery') && <small>{t('live.legend.batterySign')}</small>}
              {!reading && inspectHour <= clamped && <small>{t('live.legend.gap')}</small>}
            </ChartTooltip>
          </>
        )}
      </div>
      <div className="legend">
        <div
          className="legend-series"
          role="group"
          aria-label={t('live.legend.series')}
          aria-describedby={enabled.includes('battery') ? 'hero-battery-sign' : undefined}
        >
          {series.map((key) => (
            <button
              type="button"
              key={key}
              data-series={key}
              aria-pressed={enabled.includes(key)}
              onClick={() =>
                setDisabled((current) =>
                  current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
                )
              }
            >
              <i aria-hidden="true" />
              {label(key)}
            </button>
          ))}
        </div>
        <div className="legend-annotations">
          {bands.some((band) => band.cls.startsWith('out')) && (
            <div>
              <span className="sw sw-out" />
              {t('live.legend.outageBand')}
            </div>
          )}
          {bands.some((band) => band.cls === 'gap') && (
            <div>
              <span className="sw sw-gap" />
              {t('live.legend.gap')}
            </div>
          )}
          {enabled.includes('battery') && (
            <small id="hero-battery-sign">{t('live.legend.batterySign')}</small>
          )}
        </div>
      </div>
    </section>
  );
}
