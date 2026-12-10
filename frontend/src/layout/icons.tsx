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
