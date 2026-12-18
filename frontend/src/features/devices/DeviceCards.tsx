import { CardIcon } from '@/layout/icons';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { DeviceDto, DeviceStatus, LiveResponse } from '@/api/types';
import { Icon } from '@/layout/icons';
import { USE_MOCKS } from '@/api/mode';
import { batteryRuntime, DEMO_BACKUP_LIMIT_KW } from '@/lib/batteryRuntime';
import { useFormatter } from '@/lib/useFormatter';

const kv = (rows: [string, React.ReactNode][]) => (
  <div className="kv num">
    {rows.map(([k, v]) => (
      <div key={k}>
        <span>{k}</span>
        <span>{v}</span>
      </div>
    ))}
  </div>
);

function StatusChip({ status, logger = false }: { status: DeviceStatus; logger?: boolean }) {
  const { t } = useTranslation();
  const [cls, icon, key] =
    status === 'online'
      ? (['', 'ok', logger ? 'chOnline' : 'chNormal'] as const)
      : status === 'alarm'
        ? (['warn', 'warn', 'chAlarm'] as const)
        : (['bad', 'warn', 'chOffline'] as const);
  return (
    <span className={`chip ${cls}`.trim()}>
      <Icon name={icon} />
      {t(`devices.${key}` as 'devices.chNormal' | 'devices.chOnline')}
    </span>
  );
}

interface InverterProps {
  device: DeviceDto | undefined;
  live: LiveResponse;
  stale: boolean;
}

/** The inverter: temperature, output, grid side, backup output and the model / firmware. */
export function InverterCard({ device, live, stale }: InverterProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const p = live.power;
  const gridDown = p.gridState === 'outage';
  const v = live.readings.gridVoltageV;
  const hz = live.readings.gridFrequencyHz;
  const temp = stale ? null : live.readings.inverterTemperatureC;
  return (
    <section className="card dev rise">
      <div className="dev-h">
        <div>
          <h2>
            <CardIcon name="inverter" />
            {t('devices.invT')}
          </h2>
          <span className="s">{device ? `${device.model} · ${t('devices.invS')}` : t('devices.invS')}</span>
        </div>
        {device ? (
          <StatusChip status={device.status} />
        ) : (
          <span className="chip idle">{t('devices.chUnknown')}</span>
        )}
      </div>
      {temp !== null && (
        <div className="big1">
          <span className="v num">{fmt.number(temp)}</span>
          <span className="u">°C</span>
          <span className="s">{t('devices.invTempS')}</span>
        </div>
      )}
      {kv([
        [
          t('devices.kGrid'),
          stale
            ? '—'
            : gridDown
              ? t('devices.kGridOut')
              : v === null && hz === null
                ? '—'
                : t('devices.kGridV', {
                    v: v === null ? '—' : fmt.number(v),
                    hz: hz === null ? '—' : fmt.number(hz, 2),
                  }),
        ],
        ...(USE_MOCKS
          ? ([
              [
                t('devices.backupLoad'),
                stale ? '—' : gridDown ? `${fmt.kw(p.loadW, 2)} kW` : t('devices.backupStandby'),
              ],
            ] as [string, string][])
          : []),
        [t('devices.kYield'), t('devices.kYieldV', { a: fmt.number(live.today.productionKwh, 1) })],
      ])}
      {device && (
        <details className="more">
          <summary>{t('devices.fwT')}</summary>
          {kv([
            [t('devices.fModel'), device.model],
            ...(device.firmwareVersion
              ? ([[t('devices.fFw'), device.firmwareVersion]] as [string, string][])
              : []),
          ])}
        </details>
      )}
    </section>
  );
}

interface BatteryProps {
  live: LiveResponse;
  reservePct: number;
  capacityKwh: number | null;
  stale: boolean;
}

export function BatteryCard({ live, reservePct, capacityKwh, stale }: BatteryProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const soc = stale || live.power.batterySocPct === null ? null : live.power.batterySocPct / 100;
  const R = reservePct / 100;
  const kw = stale ? 0 : live.power.batteryW / 1000;
  const [cls, icon, key] = stale
    ? (['idle', 'dot', 'chUnknown'] as const)
    : kw > 0.05
      ? (['', 'up', 'chCharge'] as const)
      : kw < -0.05
        ? (['warn', 'down', 'chDis'] as const)
        : soc !== null && soc > 0.985
          ? (['', 'ok', 'chFull'] as const)
          : (['idle', 'dot', 'chIdle'] as const);
  const runtime = batteryRuntime({
    soc,
    reserve: R,
    capacityKwh,
    loadKw: kw < -0.05 ? -kw : null,
    maxOutputKw: USE_MOCKS ? DEMO_BACKUP_LIMIT_KW : null,
  });
  const note = runtime.exceedsLimit
    ? t('battery.limitExceeded')
    : runtime.hours === null
      ? null
      : t('battery.runtimeAt', { d: fmt.duration(runtime.hours), l: fmt.number(-kw, 2) });
  const temp = stale ? null : live.readings.batteryTemperatureC;
  return (
    <section className="card dev rise" style={{ animationDelay: '.04s' }}>
      <div className="dev-h">
        <div>
          <h2>
            <CardIcon name="battery" />
            {t('devices.batT')}
          </h2>
          <span className="s">
            {t('devices.batS', { cap: capacityKwh === null ? '—' : fmt.number(capacityKwh, 1) })}
          </span>
        </div>
        <span className={`chip ${cls}`.trim()}>
          <Icon name={icon} />
          {t(`devices.${key}` as 'devices.chFull')}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="big1">
          <span className="v num">{soc === null ? '—' : fmt.number(Math.round(soc * 100))}</span>
          <span className="u">{fmt.lang === 'fa' ? '٪' : '%'}</span>
          <span className="s">{note}</span>
        </div>
        <div className="socbar" aria-hidden="true">
          <div style={{ width: `${((soc ?? 0) * 100).toFixed(1)}%` }} />
          <i style={{ insetInlineStart: `${R * 100}%` }} />
        </div>
        <span className="hint">{t('devices.batRes', { v: fmt.percent(R * 100) })}</span>
      </div>
      {kv([
        [
          t('devices.bPower'),
          stale
            ? '—'
            : Math.abs(kw) > 0.05
              ? `${fmt.number(Math.abs(kw), 2)} kW ${kw > 0 ? '↑' : '↓'}`
              : t('devices.bIdle'),
        ],
        ...(temp === null ? [] : ([[t('devices.bTemp'), `${fmt.number(temp)}°C`]] as [string, string][])),
        [
          t('devices.bToday'),
          `${fmt.number(live.today.chargeKwh, 1)} / ${fmt.number(live.today.dischargeKwh, 1)} kWh`,
        ],
      ])}
      <Link className="lnk lnk-row" to="/battery">
        {t('devices.batMore')}
      </Link>
    </section>
  );
}

interface LoggerProps {
  device: DeviceDto | undefined;
  /** Minutes since the logger's last upload, or null while unknown. */
  ageMinutes: number | null;
  gapMinutes: number | null;
}

export function LoggerCard({ device, ageMinutes, gapMinutes }: LoggerProps) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const sig = device?.signalStrengthPct ?? null;
  const bars = [25, 50, 75, 100].map((v, i) => ({ on: sig !== null && sig >= v - 24, h: (i + 1) * 3 }));
  return (
    <section className="card dev rise" style={{ animationDelay: '.08s' }}>
      <div className="dev-h">
        <div>
          <h2>
            <CardIcon name="signal" />
            {t('devices.logT')}
          </h2>
          <span className="s">
            {device
              ? `${device.model} · ${t(USE_MOCKS ? 'devices.logDemo' : 'devices.logS')}`
              : t(USE_MOCKS ? 'devices.logDemo' : 'devices.logS')}
          </span>
        </div>
        {device ? (
          <StatusChip logger status={device.status === 'alarm' ? 'online' : device.status} />
        ) : (
          <span className="chip idle">{t('devices.chUnknown')}</span>
        )}
      </div>
      {ageMinutes !== null && (
        <div className="big1">
          <span className="v num">{fmt.number(ageMinutes)}</span>
          <span className="u">{t('devices.min')}</span>
          <span className="s">{t('devices.logAgeS')}</span>
        </div>
      )}
      {kv([
        [t('devices.lInt'), t(USE_MOCKS ? 'devices.lIntDemo' : 'devices.lIntV')],
        [t('devices.lRecv'), gapMinutes === null ? '—' : fmt.durationMinutes(gapMinutes)],
        ...(sig === null
          ? []
          : ([
              [
                t('devices.lSig'),
                <>
                  <span className="sig" aria-hidden="true">
                    {bars.map((b, i) => (
                      <i key={i} className={b.on ? 'on' : undefined} style={{ height: b.h }} />
                    ))}
                  </span>
                  {t('devices.lSigV', { v: fmt.number(sig) })}
                </>,
              ],
            ] as [string, React.ReactNode][])),
        ...(device?.firmwareVersion
          ? ([[t('devices.lFw'), device.firmwareVersion]] as [string, string][])
          : []),
      ])}
    </section>
  );
}
