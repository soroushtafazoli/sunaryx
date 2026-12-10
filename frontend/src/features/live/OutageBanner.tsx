import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import type { Banner } from './derive';
import type { Now } from './model';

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
export function OutageBanner({ banner, now, hour }: { banner: Banner | null; now: Now; hour: number }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  if (!banner) return null;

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
    <section className="alert" data-kind={banner.kind} role="status" aria-live="polite">
      <div className="al-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24">{ICONS[banner.kind]}</svg>
      </div>
      <div className="al-txt">
        <b>{title}</b>
        <span>{detail}</span>
      </div>
      <div className="al-big">
        <span className="v num">{big}</span>
        <span className="k">{bigK}</span>
      </div>
    </section>
  );
}
