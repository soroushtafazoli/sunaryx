import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';
import type { Now } from './model';

const icons = {
  solar: 'M3 10h18l2 10H1z M9 10 8 20m7-10 1 10M2 15h20M12 2v3M5 4l2 2m12-2-2 2',
  grid: 'M12 2 6 22M12 2l6 20M5 8h14M3 13h18M8 16l9 5M16 16l-9 5M4 13v3m16-3v3',
  battery: 'M2 6h18v12H2zM23 10v4M6 10v4m4-4v4m4-4v4',
  home: 'M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9',
};

export function PowerMap({ now, exp }: { now: Now; exp: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormatter();
  const l = now.L;
  // Signed from the perspective of the central bus. Only draw modeled transfers.
  const ports = [
    {
      key: 'solar',
      x: 180,
      y: 29,
      label: t('live.flow.src.solar'),
      power: l['solar-grid'] + l['solar-battery'] + l['solar-home'],
      color: 'var(--solar)',
    },
    {
      key: 'battery',
      x: 58,
      y: 143,
      label: t('live.flow.src.battery'),
      power: l['battery-home'] - l['solar-battery'],
      color: 'var(--batt)',
    },
    {
      key: 'grid',
      x: 302,
      y: 143,
      label: t('live.flow.src.grid'),
      power: l['grid-home'] - l['solar-grid'],
      color: 'var(--grid)',
    },
    {
      key: 'home',
      x: 180,
      y: 245,
      label: t(exp ? (now.outage ? 'live.flow.tgtOut.home' : 'live.flow.tgtExp.home') : 'live.flow.tgt.home'),
      power: -(l['solar-home'] + l['battery-home'] + l['grid-home']),
      color: 'var(--ink)',
    },
  ] as const;
  return (
    <svg
      className="power-map"
      viewBox="0 0 360 322"
      role="img"
      aria-label={ports.map((p) => p.label + ' ' + reading(p.power, p.key)).join(' · ')}
    >
      {ports.map(({ key, x, y, power, color }) => {
        const vertical = x === 180;
        const active = !now.gap && (key !== 'grid' || now.gridKnown) && Math.abs(power) >= 0.005;
        const d = vertical ? 'M180 ' + y + 'V143' : 'M' + x + ' 143H180';
        return (
          <g key={key} fill="none" strokeLinecap="round">
            <path
              d={d}
              stroke={active ? color : 'var(--line)'}
              strokeWidth={active ? 5 : 2}
              opacity={active ? 0.23 : 1}
            />
            {active && (
              <path
                d={d}
                stroke={color}
                strokeWidth="4"
                className="power-pulse"
                style={{ animationDirection: power > 0 ? 'normal' : 'reverse' }}
              />
            )}
          </g>
        );
      })}
      <circle cx="180" cy="143" r="32" fill="var(--panel)" stroke="var(--line)" />
      <circle cx="180" cy="143" r="26" fill="var(--sun)" className="power-hub" />
      <path d="M183 127 168 146h10l-2 13 16-20h-11z" fill="#102234" />
      {ports.map(({ key, x, y, label, power, color }) => (
        <g key={key} transform={'translate(' + x + ' ' + y + ')'}>
          <g stroke={color} strokeLinejoin="round">
            <path d="M-39 8 0 27 39 8v7L0 34l-39-19Z" fill="var(--soft)" strokeOpacity=".55" />
            <path d="M-39 8 0-11 39 8 0 27Z" fill="var(--panel)" />
            <path d="M-39 8 0-11 39 8 0 27Z" fill={color} fillOpacity=".13" />
          </g>
          <path
            d={icons[key]}
            transform="translate(-17 -23) scale(1.42)"
            fill="none"
            stroke={color}
            strokeWidth="1.55"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <g transform={key === 'solar' ? 'translate(86 -48)' : undefined}>
            <text y="49" textAnchor="middle" fill="var(--muted)" fontSize="13">
              {label}
            </text>
            <text y="69" textAnchor="middle" fill="var(--ink)" fontSize="17" fontWeight="650" direction="ltr">
              {reading(power, key)}
            </text>
          </g>
        </g>
      ))}
    </svg>
  );

  function reading(power: number, key: string) {
    if (now.gap || (key === 'grid' && !now.gridKnown)) return '—';
    const arrow =
      Math.abs(power) < 0.005
        ? ''
        : key === 'battery'
          ? power > 0
            ? '→ '
            : '← '
          : key === 'grid'
            ? power > 0
              ? '← '
              : '→ '
            : '';
    return arrow + fmt.number(Math.abs(power), 2) + ' kW';
  }
}
