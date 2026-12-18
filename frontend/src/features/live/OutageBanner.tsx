import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import { useState } from 'react';
import type { Banner, DeriveCtx } from './derive';
import { OutagePlanner } from './OutagePlanner';

const ICONS = {
  outage: (
    <>
      <path d="M13 2 L5 13 H11 L10 22 L18 10 H12 Z" />
      <path d="M3 3 L21 21" />
    </>
  ),
  heavy: (
    <>
      <path d="M12 3 L22 20 H2 Z" />
      <path d="M12 10 V14" />
      <path d="M12 17 V17.2" />
    </>
  ),
  back: <path d="M13 2 L5 13 H11 L10 22 L18 10 H12 Z" />,
};

/** The outage state: grid down, a heavy load that will drain the battery, or "grid is back" for 20 minutes. */
export function OutageBanner({ banner, ctx }: { banner: Banner | null; ctx: DeriveCtx }) {
  if (!banner) return null;
  return (
    <BannerContent
      key={banner.kind === 'back' ? 'back' : ctx.m.date + ':' + banner.sp.s}
      banner={banner}
      ctx={ctx}
    />
  );
}

function BannerContent({ banner, ctx }: { banner: Banner; ctx: DeriveCtx }) {
  const { now, hour } = ctx;
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  const fmt = useFormatter();

  const load = fmt.number(now.load, 1);
  let title: string;
  let detail: string;
  let big: string;
  let bigK: string;
  if (banner.kind === 'heavy') {
    title = t('live.alert.heavyT', { l: load });
    detail = t('live.alert.heavyD', { d: fmt.duration(banner.beforeEnd), b: fmt.outageEnd(banner.end) });
    big = fmt.duration(banner.hoursLeft);
    bigK = t('live.alert.bigK', { l: load });
  } else if (banner.kind === 'outage') {
    title = t(now.pv > 0.05 ? 'live.alert.outTSun' : 'live.alert.outT');
    detail =
      banner.end === null
        ? t('live.alert.outDUnk', { a: fmt.clock(banner.sp.s) })
        : t('live.alert.outD', {
            a: fmt.clock(banner.sp.s),
            b: fmt.outageEnd(banner.end),
            r: fmt.duration(banner.end - hour),
          });
    if (banner.onSolar) {
      big = now.soc === null ? '—' : fmt.percent(now.soc * 100);
      bigK = t('live.alert.bigKSun');
    } else {
      big = banner.hoursLeft === null ? '—' : fmt.duration(banner.hoursLeft);
      bigK = t('live.alert.bigK', { l: load });
    }
  } else {
    const { stats } = banner;
    title = t('live.alert.backT');
    detail = t('live.alert.backD', {
      d: fmt.duration(stats.hours),
      u: fmt.number(stats.usedKwh, 1),
      s: stats.minSoc === null ? '—' : fmt.percent(stats.minSoc * 100),
    });
    big = now.soc === null ? '—' : fmt.percent(now.soc * 100);
    bigK = t('live.alert.backBigK');
  }

  return (
    <section className="outage-panel">
      <div className="alert" data-kind={banner.kind}>
        <div className="al-ico" aria-hidden="true">
          <svg viewBox="0 0 24 24">{ICONS[banner.kind]}</svg>
        </div>
        <div className="al-txt" role="status">
          <b>{title}</b>
          <span>{detail}</span>
        </div>
        <div className="al-big">
          <span className="v num">{big}</span>
          <span className="k">{bigK}</span>
        </div>
        {banner.kind !== 'back' && (
          <button
            className="plan-toggle"
            type="button"
            aria-expanded={open}
            aria-controls="outage-planner"
            onClick={() => setOpen(!open)}
          >
            {t(open ? 'battery.devices.close' : 'battery.devices.open')}{' '}
            <span aria-hidden="true">{open ? '−' : '+'}</span>
          </button>
        )}
      </div>
      {banner.kind !== 'back' && (
        <div id="outage-planner" hidden={!open}>
          {open && <OutagePlanner ctx={ctx} end={banner.end} />}
        </div>
      )}
    </section>
  );
}
