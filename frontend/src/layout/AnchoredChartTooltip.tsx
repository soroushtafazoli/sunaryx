import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChartTooltip, ChartTooltipRow } from './ChartTooltip';
import type { TooltipRow } from './ChartTooltip';

export interface TooltipDetails {
  anchor: HTMLElement;
  fraction?: number;
  inside?: boolean;
  heading: string;
  rows: TooltipRow[];
  note?: string;
}

export function AnchoredChartTooltip({ id, details }: { id: string; details: TooltipDetails | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(details);
  if (details && details !== last) setLast(details);
  const content = details ?? last;
  const anchor = content?.anchor;
  const fraction = content?.fraction;
  const inside = content?.inside;

  useLayoutEffect(() => {
    const bubble = ref.current;
    if (!bubble || !anchor) return;
    const place = () => {
      const box = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? document.documentElement.clientWidth;
      const height = viewport?.height ?? document.documentElement.clientHeight;
      const margin = 8;
      const gap = 10;
      const cursor = box.left + box.width * (fraction ?? 0.5);
      const widthOfTip = bubble.offsetWidth;
      const rightSide = cursor + gap;
      const leftSide = cursor - gap - widthOfTip;
      const beside = !inside
        ? null
        : rightSide + widthOfTip <= Math.min(box.right, x + width - margin)
          ? rightSide
          : leftSide >= Math.max(box.left, x + margin)
            ? leftSide
            : null;
      const left = beside ?? cursor - widthOfTip / 2;
      const above = box.top - gap - bubble.offsetHeight;
      const below = box.bottom + gap;
      const goesAbove = above >= y + margin;
      const goesBelow = below + bubble.offsetHeight <= y + height - margin;
      const top =
        beside !== null
          ? box.top + gap
          : goesAbove
            ? above
            : goesBelow
              ? below
              : inside
                ? box.top + gap
                : above;
      bubble.style.left = `${Math.max(x + margin, Math.min(left, x + width - widthOfTip - margin))}px`;
      bubble.style.top = `${Math.max(y + margin, Math.min(top, y + height - bubble.offsetHeight - margin))}px`;
      bubble.toggleAttribute('data-offscreen', box.bottom < y || box.top > y + height);
    };
    place();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(bubble);
    observer?.observe(anchor);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    viewportEvents(window.visualViewport, 'addEventListener', place);
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      viewportEvents(window.visualViewport, 'removeEventListener', place);
    };
  }, [anchor, fraction, inside]);

  if (!content) return null;
  return createPortal(
    <ChartTooltip
      ref={ref}
      id={id}
      className="chart-tooltip-anchored"
      open={!!details}
      dir={content.anchor.closest('[dir]')?.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr'}
    >
      <b className="chart-tooltip-heading">{content.heading}</b>
      {content.rows.map(([label, value, tone], index) => (
        <ChartTooltipRow key={index} label={label} value={value} tone={tone} />
      ))}
      {content.note && <small>{content.note}</small>}
    </ChartTooltip>,
    content.anchor.closest('.zen') ?? document.body,
  );
}

function viewportEvents(
  viewport: VisualViewport | null,
  action: 'addEventListener' | 'removeEventListener',
  listener: () => void,
) {
  viewport?.[action]('resize', listener);
  viewport?.[action]('scroll', listener);
}
