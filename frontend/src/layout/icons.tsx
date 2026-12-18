// Small line icons used in chips, severity tags and notices (from design/zenith-fa/shell.js `svgIcon`).
// They inherit the colour from the surrounding text (`stroke: currentColor` is set by the chip/tag CSS).

type Name = 'warn' | 'info' | 'ok' | 'boltOff' | 'gap' | 'up' | 'down' | 'dot';

const ICONS: Record<Name, { box: number; d: string[]; circle?: [number, number, number] }> = {
  warn: { box: 20, d: ['M10 3 L18 16.5 H2 Z', 'M10 8.5 V11.5', 'M10 14 V14.2'] },
  info: { box: 20, d: ['M10 9 V14', 'M10 6 V6.2'], circle: [10, 10, 7.5] },
  ok: { box: 12, d: ['M2.5 6.3 L5 8.6 L9.5 3.6'] },
  boltOff: { box: 20, d: ['M11 2.5 L5 11 H10 L9 17.5 L15 9 H10 Z', 'M3 3 L17 17'] },
  gap: { box: 20, d: ['M3 8 Q10 2 17 8', 'M6 11 Q10 8 14 11', 'M10 14.5 V14.6', 'M3 3 L17 17'] },
  up: { box: 12, d: ['M6 10 V2.5', 'M3 5.2 L6 2.2 L9 5.2'] },
  down: { box: 12, d: ['M6 2 V9.5', 'M3 6.8 L6 9.8 L9 6.8'] },
  dot: { box: 12, d: [], circle: [6, 6, 2.4] },
};

export function Icon({ name }: { name: Name }) {
  const i = ICONS[name];
  return (
    <svg viewBox={`0 0 ${i.box} ${i.box}`} aria-hidden="true">
      {i.circle && <circle cx={i.circle[0]} cy={i.circle[1]} r={i.circle[2]} />}
      {i.d.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

const symbols = {
  panel: 'M4 10h16l2 10H2zM9 10 8 20m7-10 1 10M3 15h18M12 2v3M5 4l2 2m12-2-2 2',
  sales: 'M3 6h18v13H3zM3 10h18M7 15h4',
  schedule: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 15l3 3 5-5',
  display: 'M2 4h20v13H2zM12 17v4M8 21h8',
  source: 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
  inverter: 'M4 3h16v18H4zM7 13q2-6 5 0t5 0M8 7h3',
  battery: 'M2 6h18v12H2zM23 10v4M6 10v4m4-4v4m4-4v4',
  signal: 'M3 9Q12 1 21 9M6 13Q12 7 18 13M9 17q3-3 6 0M12 20v.2',
  chart: 'M4 4v16h17M9 16v-4m5 4V5m5 11V9',
  alert: 'M5 16v-6a7 7 0 0 1 14 0v6l2 2H3zM10 21h4',
};
export type SymbolName = keyof typeof symbols;
export function CardIcon({ name }: { name: SymbolName }) {
  return (
    <svg className="card-icon" data-icon={name} viewBox="0 0 24 24" aria-hidden="true">
      <path d={symbols[name]} />
    </svg>
  );
}
