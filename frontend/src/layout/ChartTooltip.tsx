import type { ComponentProps, ReactNode, Ref } from 'react';

export type TooltipRow = [label: string, value: string, tone?: string];

type Props = ComponentProps<'div'> & { open?: boolean; ref?: Ref<HTMLDivElement> };

export function ChartTooltip({ open = true, className = '', ...props }: Props) {
  return (
    <div
      {...props}
      className={`chart-tooltip ${className}`}
      role={open ? 'tooltip' : undefined}
      aria-hidden={!open}
      data-open={open}
    />
  );
}

export function ChartTooltipRow({
  label,
  value,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  tone?: string;
}) {
  return (
    <div className="chart-tooltip-row" data-tone={tone}>
      <span>{label}</span>
      <bdi className="num">{value}</bdi>
    </div>
  );
}
