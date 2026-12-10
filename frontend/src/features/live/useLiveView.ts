import { useMemo } from 'react';
import { useEnergyDays, useLive, useOutageLog, useSettings, useToday } from '@/api/queries';
import { USE_MOCKS } from '@/api/mode';
import { DEMO_SCENARIOS, useScenarioId } from '@/api/demoScenarios';
import { usePlantClock } from '@/lib/usePlantClock';
import type { LiveResponse, OutageRecord, PlantProfile, SettingsDto } from '@/api/types';
import { addDays } from '@/lib/dates';
import { calendarParts } from '@/lib/format';
import { useUi } from '@/settings/store';
import { buildDayModel, frameAt, liveNow } from './model';
import type { DayModel, Now } from './model';
import { scheduledWindow } from '@/lib/outageSchedule';
import type { OutageWindow } from '@/lib/outageSchedule';

export interface LiveView {
  profile: PlantProfile;
  live: LiveResponse;
  model: DayModel;
  settings: SettingsDto | undefined;
  /** Today's scheduled outage window from the settings. */
  sched: OutageWindow | null;
  /** Typical whole-house draw during an outage (kW). */
  typicalKw: number | null;
  tariff: number | null;
  tariffConfirmed: boolean;
  /** Sold kWh earlier this month (calendar of the display language), or null while unknown. */
  monthSoldBefore: number | null;
  outages: OutageRecord[];
  /** The hour on the clock now. */
  clockHour: number;
  /** The newest hour the scrubber may go to (there is no data after it). */
  maxHour: number;
  today: string;
  simulated: boolean;
  demoWeather: 'clear' | 'cloudy' | null;
  /** Full outage detection is available for demo fixtures only. */
  outageCoverageKnown: boolean;
  /** The moment shown for `hour` (replay) or the live snapshot. */
  nowAt(hour: number, replaying: boolean): Now;
}

/** Everything the live page needs, assembled from the API queries. `null` until the first snapshot is there. */
export function useLiveView(): {
  view: LiveView | null;
  query: ReturnType<typeof useLive>;
  frames: ReturnType<typeof useToday>;
  partial: boolean;
} {
  const query = useLive();
  const frames = useToday();
  const settings = useSettings();
  const lang = useUi((s) => s.lang);
  const uiProfile = useUi((s) => s.profile);
  const scenario = useScenarioId();
  const { date: today, hour: clockHour, now } = usePlantClock();
  const monthDay = calendarParts(lang, now).d;
  const monthStart = addDays(today, -(monthDay - 1));
  const yesterday = addDays(today, -1);
  const energy = useEnergyDays(monthStart, yesterday, monthDay > 1);
  const log = useOutageLog(addDays(today, -60), today);

  const live = query.data;
  // the UI store adopts the plant's profile from /live unless ?profile= locked it (design review)
  const profile = uiProfile;

  const model = useMemo(() => {
    if (!live || !frames.data) return null;
    return buildDayModel({
      date: frames.data.date,
      profile,
      kwp: live.plant.peakPowerKw,
      capacityKwh: live.plant.batteryCapacityKwh,
      reservePct: settings.data?.reserveSocPct ?? live.plant.batteryReserveSocPct,
      simulated: USE_MOCKS,
      frames: frames.data.frames,
      gaps: frames.data.gaps,
    });
  }, [live, frames.data, profile, settings.data?.reserveSocPct]);

  const view = useMemo<LiveView | null>(() => {
    if (!live || !model) return null;
    const s = settings.data;
    const sched = profile === 'export-sale' ? scheduledWindow(s?.outageSchedule) : null;
    const typicalKw = log.data
      ? log.data.typicalLoad.loadW / 1000
      : s?.outageLoad.auto === false
        ? s.outageLoad.kw
        : null;
    const sold =
      monthDay > 1 && energy.data
        ? energy.data.days.reduce((a, d) => a + (d.exportKwh ?? 0), 0)
        : monthDay > 1
          ? null
          : 0;
    const snapshot = query.isError ? { ...live, isStale: true } : live;
    const ongoingToday = log.data?.outages.find(
      (event) => event.ongoing && event.start.slice(0, 10) === today,
    );
    const lastH = model.lastH;
    return {
      profile,
      live: snapshot,
      model,
      settings: s,
      sched,
      typicalKw,
      tariff: s?.tariffPerKwh ?? live.income?.pricePerKwh ?? null,
      tariffConfirmed: live.income ? !live.income.isApproximate : (s?.tariffConfirmed ?? false),
      monthSoldBefore: sold,
      outages: log.data?.outages ?? [],
      clockHour,
      maxHour: Math.max(lastH ?? 0, Math.min(clockHour, 24)),
      today,
      simulated: USE_MOCKS,
      demoWeather: USE_MOCKS ? DEMO_SCENARIOS[scenario].weather : null,
      outageCoverageKnown: USE_MOCKS && !!log.data && !log.isError,
      nowAt: (hour, replaying) => {
        if (replaying) return frameAt(model, hour);
        const point = liveNow(model, snapshot, hour);
        return USE_MOCKS && ongoingToday
          ? { ...point, eOutSolar: ongoingToday.solarKwh, eOutBatt: ongoingToday.batteryKwh }
          : point;
      },
    };
  }, [
    live,
    model,
    query.isError,
    settings.data,
    log.data,
    log.isError,
    energy.data,
    monthDay,
    profile,
    clockHour,
    today,
    scenario,
  ]);

  return { view, query, frames, partial: settings.isError || energy.isError || log.isError };
}
