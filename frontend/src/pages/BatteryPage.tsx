import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { USE_MOCKS } from '@/api/mode';
import { DEMO_BACKUP_LIMIT_KW } from '@/lib/batteryRuntime';
import { scheduledHours, scheduledWindow } from '@/lib/outageSchedule';
import { useEnergyYears, useFramesOf, useLive, useOutageLog, useReadings, useSettings } from '@/api/queries';
import { LifeCard, OutageLog, StatsCard } from '@/features/battery/OutageHistory';
import { NextOutageCard, NowCard } from '@/features/battery/NowCards';
import { RuntimeEstimator } from '@/features/battery/RuntimeEstimator';
import { SocCard } from '@/features/battery/SocCard';
import { coverage, lastDays, outageStats, socChart } from '@/features/battery/model';
import { usePlantClock } from '@/lib/usePlantClock';
import { PageHead } from '@/layout/PageHead';
import { DataNotice, QueryState } from '@/layout/QueryState';
import { addDays } from '@/lib/dates';
import { useFormatter } from '@/lib/useFormatter';
import { useUi } from '@/settings/store';

const WEEK = 7;
const LOG_DAYS = 30;

/** Battery & backup: how ready it is now, whether it covers the next outage, the week's charge and the outage history. */
export default function BatteryPage() {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const profile = useUi((s) => s.profile);
  const exp = profile === 'export-sale';
  const { date: today, hour: hourNow } = usePlantClock();
  const live = useLive();
  const settings = useSettings();
  const log = useOutageLog(addDays(today, -LOG_DAYS), today);
  const days = useMemo(() => lastDays(today, WEEK), [today]);
  const week = useFramesOf(days, today);
  const years = useEnergyYears();
  const temp = useReadings('battery-temperature', today, true);

  const l = live.data;
  const socPct = l?.isStale || live.isError ? null : (l?.power.batterySocPct ?? null);
  const capacity = l?.plant.batteryCapacityKwh ?? null;
  const reservePct = settings.data?.reserveSocPct ?? l?.plant.batteryReserveSocPct ?? null;
  const reserve = reservePct === null ? null : reservePct / 100;
  const outputLimit = USE_MOCKS ? DEMO_BACKUP_LIMIT_KW : null;
  const outages = useMemo(() => log.data?.outages ?? [], [log.data]);
  const typicalKw = log.data
    ? log.data.typicalLoad.loadW / 1000
    : settings.data?.outageLoad.auto === false
      ? settings.data.outageLoad.kw
      : null;
  const peakKw = Math.max(0, ...outages.map((o) => o.peakLoadW)) / 1000;

  const sched = scheduledWindow(settings.data?.outageSchedule);
  const cover = coverage({
    soc: socPct === null ? null : socPct / 100,
    capacityKwh: capacity,
    reserve,
    typicalKw,
    sched: exp ? sched : null,
    hourNow,
    maxOutputKw: outputLimit,
    peakKw,
  });

  const chart = socChart(
    days.map((d, i) => ({ date: d, frames: week[i]?.data?.frames ?? [], gaps: week[i]?.data?.gaps ?? [] })),
    outages,
    today,
  );

  const tempPoints = temp.data?.points.map((p) => p.value) ?? [];
  const tempRange = tempPoints.length ? { min: Math.min(...tempPoints), max: Math.max(...tempPoints) } : null;

  return (
    <>
      <PageHead
        title={t('pages.battery.title')}
        sub={t(exp ? 'battery.subExp' : 'battery.subSelf', {
          cap: capacity === null ? '—' : fmt.number(capacity, 1),
        })}
      />
      <QueryState query={live}>
        {(now) => (
          <>
            <DataNotice
              uncertain={
                settings.isError ||
                log.isError ||
                years.isError ||
                temp.isError ||
                week.some((q) => q.isError)
              }
            />
            <div className="r21">
              <NowCard
                soc={
                  now.isStale || live.isError || now.power.batterySocPct === null
                    ? null
                    : now.power.batterySocPct / 100
                }
                capacityKwh={capacity}
                reserve={reserve}
                batteryW={now.isStale || live.isError ? null : now.power.batteryW}
                maxOutputKw={outputLimit}
                temperatureC={now.isStale || live.isError ? null : now.readings.batteryTemperatureC}
                tempRange={tempRange}
                chargedKwh={now.today.chargeKwh}
                dischargedKwh={now.today.dischargeKwh}
                loadKw={
                  now.power.gridState === 'outage' ? Math.max(0, -now.power.batteryW / 1000) : typicalKw
                }
                exp={exp}
                timeText={fmt.time(new Date(now.observedAt))}
              />
              {exp && <NextOutageCard coverage={cover} />}
            </div>

            <RuntimeEstimator
              socPct={socPct}
              reservePct={reservePct}
              capacityKwh={capacity}
              typicalKw={typicalKw}
              maxOutputKw={outputLimit}
              scheduledHours={scheduledHours(sched)}
              demo={USE_MOCKS}
            />

            <SocCard chart={chart} days={days} today={today} reserve={reserve} exp={exp} />

            <div className="row" style={{ marginTop: 24 }}>
              <OutageLog outages={outages} reservePct={reservePct} today={today} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
                <StatsCard stats={outageStats(outages, reservePct)} typicalKw={typicalKw} />
                <LifeCard
                  years={years.data}
                  capacityKwh={capacity}
                  tempC={now.isStale || live.isError ? null : now.readings.batteryTemperatureC}
                />
              </div>
            </div>
          </>
        )}
      </QueryState>
    </>
  );
}
