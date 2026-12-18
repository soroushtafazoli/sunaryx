import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import { useUi } from '@/settings/store';
import type { LiveResponse } from '@/api/types';
import type { Now } from './model';
import { createSankey } from './sankey';
import { PowerMap } from './PowerMap';
import type { NodeId, Sankey } from './sankey';

type Layout = 'self' | 'exp' | 'out';

const LAYOUTS: Record<Layout, { src: NodeId[]; tgt: NodeId[]; links: [NodeId, NodeId][] }> = {
  self: {
    src: ['solar', 'battery', 'grid'],
    tgt: ['home', 'battery', 'grid'],
    links: [
      ['solar', 'home'],
      ['solar', 'battery'],
      ['solar', 'grid'],
      ['battery', 'home'],
      ['grid', 'home'],
    ],
  },
  exp: {
    src: ['solar'],
    tgt: ['grid', 'battery', 'home'],
    links: [
      ['solar', 'grid'],
      ['solar', 'battery'],
      ['solar', 'home'],
    ],
  },
  out: {
    src: ['solar', 'battery'],
    tgt: ['home', 'battery'],
    links: [
      ['solar', 'home'],
      ['solar', 'battery'],
      ['battery', 'home'],
    ],
  },
};

/** The energy-flow card: Sankey (Solar → Grid / Battery / Home) plus the inverter and grid-quality lines. */
export function FlowCard({
  now,
  live,
  exp,
  replaying,
}: {
  now: Now;
  live: LiveResponse;
  exp: boolean;
  replaying: boolean;
}) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const lang = useUi((s) => s.lang);
  const svg = useRef<SVGSVGElement>(null);
  const sankey = useRef<Sankey | null>(null);
  const layoutKey = useRef('');
  const [compact, setCompact] = useState(false);
  const [detail, setDetail] = useState(false);
  const layout: Layout = exp ? (now.outage ? 'out' : now.grid < -0.001 ? 'self' : 'exp') : 'self';

  // follow the card's width: the narrow layout has smaller labels
  useEffect(() => {
    const el = svg.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setCompact(el.clientWidth < 480));
    ro.observe(el);
    setCompact(el.clientWidth > 0 && el.clientWidth < 480);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const key = `${layout}:${lang}:${compact}`;
    let instant = false;
    if (key !== layoutKey.current) {
      sankey.current?.destroy();
      const L = LAYOUTS[layout];
      const names = layout === 'self' ? 'tgt' : layout === 'exp' ? 'tgtExp' : 'tgtOut';
      const tgtNames = Object.fromEntries(
        L.tgt.map((id) => [id, t(`live.flow.${names}.${id}` as 'live.flow.tgt.home')]),
      );
      sankey.current = createSankey(el, {
        width: compact ? 360 : 620,
        height: compact ? 280 : 300,
        labelW: compact ? 106 : 130,
        rtl: lang === 'fa',
        fmt: (v) => fmt.number(v, 2),
        names: {
          src: Object.fromEntries(L.src.map((id) => [id, t(`live.flow.src.${id as 'solar'}`)])),
          tgt: tgtNames,
        },
        ...L,
      });
      layoutKey.current = key;
      instant = true;
    }
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    sankey.current?.update(now.L, instant || replaying || reducedMotion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, layout, lang, compact, t, replaying]);

  useEffect(() => () => sankey.current?.destroy(), []);

  // readings are only known for the live moment, not for a replayed one
  const temp = replaying || now.gap ? null : live.readings.inverterTemperatureC;
  const v = replaying || now.gap ? null : live.readings.gridVoltageV;
  const hz = live.readings.gridFrequencyHz;
  return (
    <section
      className="card power-panel rise"
      style={{ animationDelay: '.08s' }}
      aria-label={t('live.flow.title')}
    >
      <div className="card-h">
        <h2>{t('live.flow.title')}</h2>
        <button type="button" className="flow-switch" onClick={() => setDetail(!detail)}>
          {t(detail ? 'live.flow.map' : 'live.flow.breakdown')}
        </button>
      </div>
      <span className="flow-caption">{now.gap ? t('live.flow.noData') : t('live.flow.estimated')}</span>
      <div className="flow-stage">
        {!detail && <PowerMap now={now} exp={exp} />}
        <div hidden={!detail}>
          <svg
            ref={svg}
            className={`sankey${now.gap ? ' stale' : ''}`}
            role="img"
            aria-label={t('live.flow.title')}
          />
        </div>
      </div>
      <div className="flow-foot">
        <div>
          <b>{t('live.flow.inverter')}</b>
          <span>{temp === null ? '—' : t('live.flow.invLine', { t: fmt.number(Math.round(temp)) })}</span>
        </div>
        <div>
          <b>{t('live.flow.gridQuality')}</b>
          <span>
            {now.gap
              ? '—'
              : now.outage
                ? t('live.flow.gridLineOut')
                : v === null
                  ? '—'
                  : t('live.flow.gridLine', {
                      v: fmt.number(Math.round(v)),
                      hz: hz === null ? '—' : fmt.number(hz, 2),
                    })}
          </span>
        </div>
      </div>
    </section>
  );
}
