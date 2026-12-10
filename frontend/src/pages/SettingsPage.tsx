import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { ApiError } from '@/api';
import { USE_MOCKS } from '@/api/mode';
import { demoCalculationDefaults } from '@/api/mock/plant';
import { DEMO_BACKUP_LIMIT_KW } from '@/lib/batteryRuntime';
import { useEnergyDays, useLive, useOutageLog, useSaveSettings, useSettings } from '@/api/queries';
import { coverage } from '@/features/battery/model';
import { usePlantClock } from '@/lib/usePlantClock';
import { scheduledWindow } from '@/lib/outageSchedule';
import {
  DisplayCard,
  DemoEnvironmentCard,
  OutageCard,
  PlantCard,
  SourceCard,
  TariffCard,
  TelegramCard,
} from '@/features/settings/Sections';
import type { Update } from '@/features/settings/Sections';
import { PageHead } from '@/layout/PageHead';
import { QueryState } from '@/layout/QueryState';
import { addDays } from '@/lib/dates';
import { calendarParts } from '@/lib/format';
import { useUi } from '@/settings/store';

type Toast = { kind: 'ok' | 'err'; text: string } | null;

/** Settings: plant, tariff, outage schedule, language and theme, Telegram alerts and the data source. Every change saves at once. */
export default function SettingsPage() {
  const { t } = useTranslation();
  const lang = useUi((s) => s.lang);
  const profile = useUi((s) => s.profile);
  const settings = useSettings();
  const live = useLive();
  const save = useSaveSettings();
  const { date: today, hour: hourNow, now } = usePlantClock();
  const monthDay = calendarParts(lang, now).d;
  const log = useOutageLog(addDays(today, -30), today);
  const energy = useEnergyDays(addDays(today, -(monthDay - 1)), addDays(today, -1), monthDay > 1);

  const [toast, setToast] = useState<Toast>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flash = (next: Toast) => {
    setToast(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 2200);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const update: Update = (change, message) => {
    if (!settings.data) return;
    setToast(null);
    clearTimeout(timer.current);
    void save.mutateAsync(change).then(
      () => flash({ kind: 'ok', text: message ?? t('settingsPage.saved') }),
      (error: unknown) =>
        flash({
          kind: 'err',
          text: error instanceof ApiError ? error.message : t('settingsPage.saveFailed'),
        }),
    );
  };

  // deep links from other pages: /settings#tariff, /settings#outage
  const { hash } = useLocation();
  const ready = settings.data !== undefined;
  useEffect(() => {
    if (!hash || !ready) return;
    const el = document.getElementById(hash.slice(1));
    if (!el) return;
    el.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
    el.style.boxShadow = '0 0 0 2px var(--ink)';
    const id = setTimeout(() => (el.style.boxShadow = ''), 1800);
    return () => clearTimeout(id);
  }, [hash, ready]);

  const snapshot = live.data;
  const liveExport =
    !live.isError && !snapshot?.isStale && snapshot?.observedAt.slice(0, 10) === today
      ? snapshot.today.exportKwh
      : null;
  const soldToday = liveExport === 0 && !USE_MOCKS && snapshot?.source !== 'simulator' ? null : liveExport;
  const previous = energy.data?.days.flatMap((day) =>
    !day.missing &&
    day.exportKwh !== null &&
    (USE_MOCKS || snapshot?.source === 'simulator' || day.exportKwh > 0)
      ? [day.exportKwh]
      : [],
  );
  const soldMonth =
    monthDay === 1
      ? soldToday
      : energy.isError || !previous?.length
        ? null
        : previous.reduce((total, kwh) => total + kwh, soldToday ?? 0);

  return (
    <>
      <PageHead
        title={t('pages.settings.title')}
        sub={t(USE_MOCKS ? 'settingsPage.demoSubtitle' : 'pages.settings.sub')}
      />
      <p className="settings-feedback" role="status" data-kind={toast?.kind}>
        {save.isPending ? t('settingsPage.applying') : (toast?.text ?? t('settingsPage.autoApply'))}
      </p>
      <QueryState query={settings}>
        {(s) => {
          const l = live.data;
          const cover = coverage({
            soc:
              l?.isStale || live.isError || l?.power.batterySocPct == null
                ? null
                : l.power.batterySocPct / 100,
            capacityKwh: l?.plant.batteryCapacityKwh ?? null,
            reserve: s.reserveSocPct / 100,
            typicalKw: s.outageLoad.auto
              ? log.data
                ? log.data.typicalLoad.loadW / 1000
                : null
              : s.outageLoad.kw,
            sched: profile === 'export-sale' ? scheduledWindow(s.outageSchedule) : null,
            hourNow,
            maxOutputKw: USE_MOCKS ? DEMO_BACKUP_LIMIT_KW : null,
            peakKw: 0,
          });
          return (
            <div className="set-grid">
              <PlantCard s={s} update={update} live={l} typicalLoad={log.data?.typicalLoad} />
              <TariffCard s={s} update={update} soldToday={soldToday} soldMonth={soldMonth} />
              <OutageCard s={s} update={update} cover={cover} />
              <DisplayCard update={update} />
              {USE_MOCKS ? (
                <DemoEnvironmentCard
                  onReset={() =>
                    update(
                      (current) => ({ ...current, ...demoCalculationDefaults() }),
                      t('settingsPage.resetDone'),
                    )
                  }
                />
              ) : (
                <>
                  <TelegramCard s={s} update={update} />
                  <SourceCard s={s} />
                </>
              )}
            </div>
          );
        }}
      </QueryState>
    </>
  );
}
