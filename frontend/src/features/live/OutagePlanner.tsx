import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import { batteryRuntime, DEMO_BACKUP_LIMIT_KW, DISCHARGE_EFFICIENCY } from '@/lib/batteryRuntime';
import { AppliancePicker } from '@/features/battery/AppliancePicker';
import { useAppliances } from '@/features/battery/appliances';
import { simulationStatus } from '@/features/battery/model';
import type { DeriveCtx } from './derive';

export function OutagePlanner({ ctx, end }: { ctx: DeriveCtx; end: number | null }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const devices = useAppliances();
  const { now, m, hour } = ctx;
  const maxOutputKw = m.simulated ? DEMO_BACKUP_LIMIT_KW : null;
  const remaining = end !== null && end > hour ? end - hour : null;
  const run = batteryRuntime({
    soc: now.gap ? null : now.soc,
    reserve: m.RES,
    capacityKwh: m.CAP,
    loadKw: devices.loadKw,
    maxOutputKw,
  });
  const status = simulationStatus(run, maxOutputKw, remaining);
  const hours = status === 'Unknown' ? null : run.hours;
  const delta = hours !== null && remaining !== null ? hours - remaining : null;
  const message =
    devices.loadKw === 0
      ? t('battery.devices.empty')
      : delta !== null
        ? t(delta < 0 ? 'battery.devices.short' : 'battery.devices.spare', {
            duration: fmt.duration(Math.abs(delta)),
          })
        : hours !== null
          ? t('battery.devices.noEnd')
          : t(`battery.simReason.${status}`);
  return (
    <section className="planner card rise" aria-labelledby="plan-title">
      <div className="card-h">
        <h2 id="plan-title">{t('battery.devices.title')}</h2>
        <button type="button" className="flow-switch" onClick={devices.reset}>
          {t('battery.simReset')}
        </button>
      </div>
      <div className="planner-grid">
        <AppliancePicker {...devices} />
        <div className="plan-result" data-status={status} role="status" aria-atomic="true">
          <div className="plan-values">
            <div>
              {t('battery.simLoad')}
              <b dir="ltr" className="num">
                {fmt.number(devices.loadKw, 2)} kW
              </b>
            </div>
            <div>
              {t('battery.simRuntime')}
              <b className="num">{hours === null ? '—' : fmt.duration(hours)}</b>
            </div>
          </div>
          {remaining !== null && end !== null && (
            <>
              <div className="plan-target">
                {t('battery.devices.target', { time: fmt.outageEnd(end), duration: fmt.duration(remaining) })}
              </div>
              {hours !== null && (
                <div className="plan-meter" aria-hidden="true">
                  <div style={{ width: Math.min(100, (hours / remaining) * 100) + '%' }} />
                </div>
              )}
            </>
          )}
          <strong>{message}</strong>
        </div>
      </div>
      <p className="cap">
        {t('battery.simAssumptions', { efficiency: fmt.percent(DISCHARGE_EFFICIENCY * 100) })}{' '}
        {maxOutputKw !== null && t('battery.devices.limit', { value: fmt.number(maxOutputKw) })}
      </p>
    </section>
  );
}
