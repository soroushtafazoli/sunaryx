import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { USE_MOCKS } from '@/api/mode';
import {
  useAcknowledgeAlarm,
  useAlarms,
  useDevices,
  useEnergyDays,
  useLive,
  useOutageLog,
  useReadings,
  useSettings,
  useToday,
} from '@/api/queries';
import { BatteryCard, InverterCard, LoggerCard } from '@/features/devices/DeviceCards';
import { Events } from '@/features/devices/Events';
import { buildEvents, stringGap, stringGaps, voltageChart } from '@/features/devices/model';
import { PvStrings } from '@/features/devices/Strings';
import { VoltageCard } from '@/features/devices/VoltageCard';
import { PageHead } from '@/layout/PageHead';
import { DataNotice, QueryState } from '@/layout/QueryState';
import { addDays, dayAnchor } from '@/lib/dates';
import { usePlantClock } from '@/lib/usePlantClock';
import { useFormatter } from '@/lib/useFormatter';
import { useUi } from '@/settings/store';

const EVENT_DAYS = 30;

/** Devices & alerts: inverter, battery and data logger, the PV strings, grid voltage and the event list. */
export default function DevicesPage() {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const exp = useUi((s) => s.profile) === 'export-sale';
  const { date: today } = usePlantClock();
  const yesterday = addDays(today, -1);

  const live = useLive();
  const devices = useDevices();
  const alarms = useAlarms();
  const log = useOutageLog(addDays(today, -EVENT_DAYS), today);
  const settings = useSettings();
  const frames = useToday();
  const days = useEnergyDays(addDays(today, -(EVENT_DAYS - 1)), today);
  const vToday = useReadings('grid-voltage', today, true);
  const vYesterday = useReadings('grid-voltage', yesterday, false);
  const ack = useAcknowledgeAlarm();

  const l = live.data;
  const current = l && !l.isStale && !live.isError ? l : undefined;
  const nowMs = l ? Date.parse(l.serverTime) : 0;
  const reservePct = settings.data?.reserveSocPct ?? l?.plant.batteryReserveSocPct ?? 20;
  const outages = useMemo(() => log.data?.outages ?? [], [log.data]);
  const dayList = useMemo(() => days.data?.days ?? [], [days.data]);

  const events = useMemo(
    () =>
      buildEvents({
        alarms: alarms.data ?? [],
        outages,
        gaps: frames.data?.gaps ?? [],
        days: dayList,
        monitoringStart: days.data?.monitoringStart ?? null,
        stringGapPct: current ? stringGap(current.today.pv1Kwh, current.today.pv2Kwh) : 0,
        gridState: log.isError ? null : (current?.power.gridState ?? null),
        observedAt: current?.observedAt ?? null,
        alarmsUncertain: alarms.isError,
        tariffConfirmed: settings.data?.tariffConfirmed ?? (l?.income ? !l.income.isApproximate : true),
        tariff: settings.data?.tariffPerKwh ?? l?.income?.pricePerKwh ?? 0,
        exp,
        reservePct,
        today,
      }),
    [
      alarms.data,
      outages,
      frames.data,
      dayList,
      days.data,
      l,
      settings.data,
      exp,
      reservePct,
      today,
      current,
      log.isError,
      alarms.isError,
    ],
  );

  const inverter = devices.data?.find((d) => d.kind === 'inverter');
  const logger = devices.data?.find((d) => d.kind === 'collector');
  const online = devices.data?.filter((d) => d.status === 'online').length ?? 0;
  const open = events.filter((e) => e.status === 'active').length;

  const ageMinutes = logger?.lastSeenAt
    ? Math.max(0, Math.round((nowMs - Date.parse(logger.lastSeenAt)) / 60000))
    : null;
  const gapMin = frames.data ? frames.data.gaps.reduce((sum, gap) => sum + gap.minutes, 0) : null;

  const voltage = [...(vYesterday.data?.points ?? []), ...(vToday.data?.points ?? [])];
  const chart = voltageChart(voltage, nowMs, outages);

  const sub = l
    ? t('devices.sub', {
        d: fmt.number(online),
        o: fmt.number(open),
        w: fmt.longDate(dayAnchor(today)),
        h: fmt.time(new Date(nowMs)),
      })
    : undefined;

  return (
    <>
      <PageHead title={t('pages.devices.title')} sub={sub} />
      <QueryState query={live}>
        {(now) => (
          <>
            <DataNotice
              uncertain={
                devices.isError ||
                alarms.isError ||
                log.isError ||
                settings.isError ||
                frames.isError ||
                days.isError ||
                vToday.isError ||
                vYesterday.isError
              }
            />
            <div className="dev-grid">
              <InverterCard device={inverter} live={now} stale={now.isStale || live.isError} />
              <BatteryCard
                live={now}
                reservePct={reservePct}
                capacityKwh={now.plant.batteryCapacityKwh}
                stale={now.isStale || live.isError}
              />
              <LoggerCard device={logger} ageMinutes={ageMinutes} gapMinutes={gapMin} />
            </div>

            <div className="row" style={{ marginTop: 24 }}>
              <PvStrings
                live={now}
                week={stringGaps(dayList.slice(-7))}
                stale={now.isStale || live.isError}
              />
              <VoltageCard chart={chart} endMs={nowMs} hasData={voltage.length > 1} />
            </div>

            <Events
              events={events}
              today={today}
              demo={USE_MOCKS}
              loading={alarms.isPending || log.isPending || frames.isPending || days.isPending}
              incomplete={alarms.isError || log.isError || frames.isError || days.isError}
              onAcknowledge={(id) => ack.mutate(id)}
              acknowledging={ack.isPending}
            />
            {ack.isError && (
              <p className="data-notice" role="alert">
                {t('devices.ackFailed')}
              </p>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
