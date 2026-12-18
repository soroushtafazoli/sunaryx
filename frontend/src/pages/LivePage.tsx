import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHead } from '@/layout/PageHead';
import { DataNotice, QueryState } from '@/layout/QueryState';
import { banner as deriveBanner } from '@/features/live/derive';
import type { DeriveCtx } from '@/features/live/derive';
import { AttentionCard, ExportCards, OutagesCard, SelfCards, TodaySoFar } from '@/features/live/Cards';
import { FlowCard } from '@/features/live/FlowCard';
import { Hero } from '@/features/live/Hero';
import { skyAt } from '@/features/live/model';
import { OutageBanner } from '@/features/live/OutageBanner';
import { Scrubber } from '@/features/live/Scrubber';
import { useDayPlayback } from '@/lib/useDayPlayback';
import { useLiveView } from '@/features/live/useLiveView';
import type { LiveView } from '@/features/live/useLiveView';
import { readSkyOverride } from '@/settings/bootstrap';
import { uiStore, useUi } from '@/settings/store';

/** The live page: sky hero with the replay scrubber, energy flow, today's numbers, and (export plant) the outage state. */
export default function LivePage() {
  const { t } = useTranslation();
  const { view, query, frames, partial } = useLiveView();
  // QueryState shows the loading / error state until the first snapshot is there
  return (
    <>
      <PageHead title={t('pages.live.title')} hidden />
      <QueryState query={query}>
        {() => (
          <QueryState query={frames}>
            {() => (
              <>
                <DataNotice uncertain={partial} />
                {view && <LiveContent view={view} />}
              </>
            )}
          </QueryState>
        )}
      </QueryState>
    </>
  );
}

function LiveContent({ view }: { view: LiveView }) {
  const { hour: replayHour, playing, seek, toggle } = useDayPlayback(view.maxHour, 1.6, 0.1);
  const replaying = replayHour !== null;
  const hour = replayHour ?? view.clockHour;
  const exp = view.profile === 'export-sale';
  const now = view.nowAt(hour, replaying);

  // the sky palette follows the sun (or the theme setting, or ?sky= for design review)
  const theme = useUi((s) => s.theme);
  const urlSky = useMemo(() => readSkyOverride(), []);
  const sky =
    urlSky ??
    (theme === 'light' ? 'day' : theme === 'dark' ? 'night' : skyAt(hour, view.model.SR, view.model.SS));
  useEffect(() => uiStore.setSkyOverride(sky), [sky]);
  useEffect(() => () => uiStore.setSkyOverride(urlSky), [urlSky]);

  const ctx: DeriveCtx = { m: view.model, now, hour, sched: view.sched, typicalKw: view.typicalKw };
  const inOut = exp && now.outage && !now.gap;
  const bannerState = exp ? deriveBanner(ctx, inOut) : null;

  return (
    <>
      {exp && <OutageBanner banner={bannerState} ctx={ctx} />}
      <div className="live-overview">
        <div className="production-panel">
          <Hero view={view} now={now} hour={hour} />
          <Scrubber
            hour={hour}
            maxHour={view.maxHour}
            live={!replaying}
            playing={playing}
            onScrub={seek}
            onPlay={toggle}
            onLive={() => seek(null)}
          />
        </div>
        <FlowCard now={now} live={view.live} exp={exp} replaying={replaying} />
      </div>
      <div className="live-metrics">
        {exp ? <ExportCards view={view} ctx={ctx} inOut={inOut} /> : <SelfCards ctx={ctx} />}
      </div>

      <div className="row" style={{ marginTop: 24 }}>
        <TodaySoFar ctx={ctx} view={view} replaying={replaying} />
        {exp ? (
          <OutagesCard view={view} ctx={ctx} inOut={inOut} live={!replaying} />
        ) : (
          <AttentionCard view={view} ctx={ctx} exp={false} />
        )}
      </div>

      {exp && (
        <div className="row" style={{ marginTop: 24 }}>
          <AttentionCard view={view} ctx={ctx} exp />
        </div>
      )}
    </>
  );
}
