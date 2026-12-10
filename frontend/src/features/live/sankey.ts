import type { LinkId } from './model';

// The energy-flow diagram of the prototype (design/zenith-fa/sankey.js) as a small imperative class: the SVG is
// built once per layout and the values are tweened, which is what makes the bands glide when the numbers change.

export type NodeId = 'solar' | 'battery' | 'grid' | 'home';

export interface SankeyOptions {
  width: number;
  height: number;
  labelW: number;
  nodeW?: number;
  gap?: number;
  padY?: number;
  rtl: boolean;
  /** kW formatter (locale digits). */
  fmt: (kw: number) => string;
  names: { src: Partial<Record<NodeId, string>>; tgt: Partial<Record<NodeId, string>> };
  src: NodeId[];
  tgt: NodeId[];
  links: [NodeId, NodeId][];
}

interface Flows {
  src: Record<string, number>;
  tgt: Record<string, number>;
  links: Record<string, number>;
}

const NS = 'http://www.w3.org/2000/svg';
const COLOR: Record<NodeId, string> = {
  solar: 'var(--solar)',
  battery: 'var(--batt)',
  grid: 'var(--grid)',
  home: 'var(--ink)',
};

export interface Sankey {
  update(links: Partial<Record<LinkId, number>>, instant?: boolean): void;
  destroy(): void;
}

export function createSankey(svg: SVGSVGElement, o: SankeyOptions): Sankey {
  const W = o.width;
  const H = o.height;
  const NW = o.nodeW ?? 10;
  const GAP = o.gap ?? 44;
  const LBL = o.labelW;
  const PADY = o.padY ?? 16;
  const X = (x: number) => (o.rtl ? W - x : x);
  const el = <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs: Record<string, string | number> = {},
    parent: Element = svg,
  ) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, String(attrs[k]));
    parent.appendChild(e);
    return e;
  };

  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.direction = 'ltr';
  const x0 = LBL + NW;
  const x1 = W - LBL - NW;
  const xm = (x0 + x1) / 2;
  const defs = el('defs');
  const uid = Math.random().toString(36).slice(2, 7);
  const bands: Record<string, SVGPathElement> = {};
  const parts: Record<string, SVGPathElement> = {};
  type NodeEls = { g: SVGGElement; rect: SVGRectElement; name: SVGTextElement; val: SVGTextElement };
  const nodes: { src: Record<string, NodeEls>; tgt: Record<string, NodeEls> } = { src: {}, tgt: {} };

  o.links.forEach(([s, t]) => {
    const g = el(
      'linearGradient',
      { id: `skg-${uid}-${s}-${t}`, gradientUnits: 'userSpaceOnUse', x1: X(x0), x2: X(x1), y1: 0, y2: 0 },
      defs,
    );
    el('stop', { offset: '0', style: `stop-color:${COLOR[s]}` }, g);
    el('stop', { offset: '1', style: `stop-color:${COLOR[t]}` }, g);
  });
  const gB = el('g');
  const gP = el('g');
  o.links.forEach(([s, t]) => {
    const k = `${s}-${t}`;
    bands[k] = el('path', { class: 'sk-band', fill: `url(#skg-${uid}-${k})` }, gB);
    parts[k] = el('path', { class: 'sk-flow', fill: 'none' }, gP);
  });

  const mkNode = (side: 'src' | 'tgt', id: NodeId): NodeEls => {
    const g = el('g', { class: 'sk-node' });
    const rect = el('rect', { width: NW, rx: NW / 2, style: `fill:${COLOR[id]}` }, g);
    const name = el('text', { class: 'sk-name' }, g);
    const val = el('text', { class: 'sk-val' }, g);
    const left = (side === 'src') !== o.rtl;
    const lx = left ? LBL - 14 : W - LBL + 14;
    for (const t of [name, val]) {
      t.setAttribute('x', String(lx));
      t.setAttribute('text-anchor', left ? 'end' : 'start');
    }
    rect.setAttribute('x', String(left ? LBL : W - LBL - NW));
    name.textContent = o.names[side][id] ?? '';
    return { g, rect, name, val };
  };
  o.src.forEach((id) => (nodes.src[id] = mkNode('src', id)));
  o.tgt.forEach((id) => (nodes.tgt[id] = mkNode('tgt', id)));

  const flows = (L: Partial<Record<LinkId, number>>): Flows => {
    const f: Flows = { src: {}, tgt: {}, links: {} };
    o.src.forEach((id) => (f.src[id] = 0));
    o.tgt.forEach((id) => (f.tgt[id] = 0));
    o.links.forEach(([s, t]) => {
      const v = Math.max(0, L[`${s}-${t}` as LinkId] ?? 0);
      f.links[`${s}-${t}`] = v;
      f.src[s] = (f.src[s] ?? 0) + v;
      f.tgt[t] = (f.tgt[t] ?? 0) + v;
    });
    return f;
  };

  let cur: Flows | null = null;
  let raf = 0;

  function draw(f: Flows) {
    const total = Math.max(
      0.05,
      o.src.reduce((a, id) => a + (f.src[id] ?? 0), 0),
    );
    const n = Math.max(o.src.length, o.tgt.length);
    const k = (H - 2 * PADY - GAP * (n - 1) - 3 * n) / total;
    const place = (side: 'src' | 'tgt', ids: NodeId[]) => {
      let y = PADY;
      const pos: Record<string, number> = {};
      ids.forEach((id) => {
        const v = f[side][id] ?? 0;
        const h = v * k + 3;
        const nd = nodes[side][id]!;
        nd.rect.setAttribute('y', String(y));
        nd.rect.setAttribute('height', String(h));
        nd.g.classList.toggle('off', v < 0.03);
        nd.name.setAttribute('y', String(y + h / 2 - 4));
        nd.val.setAttribute('y', String(y + h / 2 + 17));
        nd.val.textContent = `${o.fmt(v)} kW`;
        pos[id] = y + 1.5;
        y += h + GAP;
      });
      return pos;
    };
    const so = place('src', o.src);
    const to = place('tgt', o.tgt);
    // centre the shorter side so a 2-node column does not hug the top
    const shift = (side: 'src' | 'tgt', ids: NodeId[], pos: Record<string, number>) => {
      const last = nodes[side][ids[ids.length - 1]!]!.rect;
      const end = Number(last.getAttribute('y')) + Number(last.getAttribute('height'));
      const d = (H - PADY - end) / 2;
      if (d < 1) return;
      ids.forEach((id) => {
        const nd = nodes[side][id]!;
        for (const part of [nd.rect, nd.name, nd.val]) {
          part.setAttribute('y', String(Number(part.getAttribute('y')) + d));
        }
        pos[id] = (pos[id] ?? 0) + d;
      });
    };
    shift('src', o.src, so);
    shift('tgt', o.tgt, to);
    o.links.forEach(([s, t]) => {
      const key = `${s}-${t}`;
      const w = (f.links[key] ?? 0) * k;
      const sy = so[s] ?? 0;
      const ty = to[t] ?? 0;
      so[s] = sy + w;
      to[t] = ty + w;
      bands[key]!.setAttribute(
        'd',
        `M${X(x0)},${sy} C${X(xm)},${sy} ${X(xm)},${ty} ${X(x1)},${ty} L${X(x1)},${ty + w} C${X(xm)},${ty + w} ${X(xm)},${sy + w} ${X(x0)},${sy + w} Z`,
      );
      parts[key]!.setAttribute(
        'd',
        `M${X(x0)},${sy + w / 2} C${X(xm)},${sy + w / 2} ${X(xm)},${ty + w / 2} ${X(x1)},${ty + w / 2}`,
      );
      parts[key]!.style.strokeWidth = String(Math.min(3, w * 0.22));
      parts[key]!.style.opacity = w < 1.5 ? '0' : '1';
      bands[key]!.style.display = w < 0.3 ? 'none' : '';
    });
  }

  const lerp = (a: Flows, b: Flows, e: number): Flows => {
    const mix = (x: Record<string, number>, y: Record<string, number>) => {
      const r: Record<string, number> = {};
      for (const key in x) r[key] = x[key]! + ((y[key] ?? 0) - x[key]!) * e;
      return r;
    };
    return { src: mix(a.src, b.src), tgt: mix(a.tgt, b.tgt), links: mix(a.links, b.links) };
  };

  return {
    update(L, instant = false) {
      const target = flows(L);
      cancelAnimationFrame(raf);
      if (!cur || instant || typeof requestAnimationFrame === 'undefined') {
        cur = target;
        draw(cur);
        return;
      }
      const from = cur;
      const t0 = performance.now();
      const dur = 650;
      const step = (now: number) => {
        const q = Math.min(1, (now - t0) / dur);
        const e = 1 - Math.pow(1 - q, 3);
        cur = lerp(from, target, e);
        draw(cur);
        if (q < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    },
    destroy() {
      cancelAnimationFrame(raf);
    },
  };
}
