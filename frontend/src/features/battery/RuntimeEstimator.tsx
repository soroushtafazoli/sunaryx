import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { batteryRuntime, DISCHARGE_EFFICIENCY } from '@/lib/batteryRuntime';
import { useFormatter } from '@/lib/useFormatter';
import { simulationStatus } from './model';

import { AppliancePicker } from './AppliancePicker';
import { useAppliances } from './appliances';

const PRESETS = ['essential', 'typical', 'heavy', 'custom', 'devices'] as const;
type Preset = (typeof PRESETS)[number];

interface Props {
  socPct: number | null;
  reservePct: number | null;
  capacityKwh: number | null;
  typicalKw: number | null;
  maxOutputKw: number | null;
  scheduledHours: number | null;
  demo: boolean;
}

export function RuntimeEstimator(p: Props) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const [preset, setPreset] = useState<Preset>('typical');
  const devices = useAppliances();
  const [custom, setCustom] = useState('');
  const [soc, setSoc] = useState<string>();
  const [reserve, setReserve] = useState<string>();
  const parse = (input: string) => (input === '' || !Number.isFinite(Number(input)) ? null : Number(input));
  const percentage = (input: string | undefined, baseline: number | null) => {
    const value = input === undefined ? baseline : parse(input);
    return value !== null && value >= 0 && value <= 100 ? value / 100 : null;
  };
  const typical = p.typicalKw ?? (p.demo ? 1.1 : null);
  const customKw = parse(custom);
  const loads = {
    devices: devices.loadKw,
    essential: 0.4,
    typical,
    heavy: 3.2,
    custom: customKw !== null && customKw >= 0.001 ? customKw : null,
  };
  const loadKw = loads[preset];
  const runtime = batteryRuntime({
    soc: percentage(soc, p.socPct),
    reserve: percentage(reserve, p.reservePct),
    capacityKwh: p.capacityKwh,
    loadKw,
    maxOutputKw: p.maxOutputKw,
  });
  const status = simulationStatus(runtime, p.maxOutputKw, p.scheduledHours);
  const display = (value: number | null, unit: string, digits = 1) =>
    value === null
      ? '—'
      : fmt.lang === 'fa'
        ? `\u2066${fmt.number(value, digits)}\u00a0${unit}\u2069`
        : `${fmt.number(value, digits)} ${unit}`;
  const pct = (value: number | null) => (value === null ? t('battery.simUnknown') : fmt.percent(value));
  const reset = () => {
    devices.reset();
    setPreset('typical');
    setCustom('');
    setSoc(undefined);
    setReserve(undefined);
  };
  const resultRows = [
    [t('battery.simEnergy'), display(runtime.availableKwh, 'kWh', 2)],
    [
      t('battery.simRuntime'),
      status === 'Unknown' || runtime.hours === null ? '—' : fmt.duration(runtime.hours),
    ],
    [t('battery.simLoad'), display(loadKw, 'kW', 2)],
    [t('battery.simLimit'), display(p.maxOutputKw, 'kW', 2)],
  ];

  return (
    <section className="card rise runtime-card" aria-labelledby="runtime-title">
      <div className="card-h runtime-head">
        <div>
          <h2 id="runtime-title">{t('battery.simTitle')}</h2>
          <p>{t('battery.simIntro')}</p>
        </div>
        <button type="button" className="btn" onClick={reset}>
          {t('battery.simReset')}
        </button>
      </div>
      <div className="runtime-grid">
        <div>
          <p className="runtime-baseline">
            {t(p.demo ? 'battery.simScenario' : 'battery.simActual', {
              soc: pct(p.socPct),
              reserve: pct(p.reservePct),
              capacity: display(p.capacityKwh, 'kWh', 2),
            })}
          </p>
          <fieldset className="runtime-presets">
            <legend>{t('battery.simHousehold')}</legend>
            <div className="runtime-options">
              {PRESETS.map((id) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="runtime-load"
                    checked={preset === id}
                    onChange={() => setPreset(id)}
                  />
                  <span>
                    <b>{t(`battery.simPreset.${id}`)}</b>
                    {id !== 'custom' && <small className="num">{display(loads[id], 'kW', 2)}</small>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {preset === 'devices' && <AppliancePicker {...devices} />}
          <div className="runtime-inputs">
            {preset === 'custom' && (
              <label>
                {t('battery.simCustom')}
                <input
                  type="number"
                  dir="ltr"
                  inputMode="decimal"
                  min="0.001"
                  step="any"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
              </label>
            )}
            <label>
              {t('battery.simSoc')}
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                min="0"
                max="100"
                step="any"
                placeholder={t('battery.simUnknown')}
                value={soc ?? p.socPct ?? ''}
                onChange={(e) => setSoc(e.target.value)}
              />
            </label>
            <label>
              {t('battery.simReserve')}
              <input
                type="number"
                dir="ltr"
                inputMode="decimal"
                min="0"
                max="100"
                step="any"
                placeholder={t('battery.simUnknown')}
                value={reserve ?? p.reservePct ?? ''}
                onChange={(e) => setReserve(e.target.value)}
              />
            </label>
          </div>
        </div>
        <div className="runtime-results" aria-live="polite" aria-atomic="true">
          <span className="runtime-status" data-status={status}>
            {t(`battery.simState.${status}`)}
          </span>
          <p>{loadKw === 0 ? t('battery.devices.empty') : t(`battery.simReason.${status}`)}</p>
          <dl>
            {resultRows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className="num">{value}</dd>
              </div>
            ))}
          </dl>
          {p.scheduledHours !== null && (
            <p className="runtime-schedule">
              {t(`battery.simSchedule.${status}`, { duration: fmt.duration(p.scheduledHours) })}
            </p>
          )}
        </div>
      </div>
      <p className="cap">
        {t('battery.simAssumptions', { efficiency: fmt.percent(DISCHARGE_EFFICIENCY * 100) })}
      </p>
    </section>
  );
}
