import { fireEvent, render, screen, within } from '@testing-library/react';
import { mockToday } from '@/api/mock/today';
import type { TodayResponse } from '@/api/types';
import i18n from '@/i18n';
import { DayChart } from './DayChart';
import { HeatCalendar } from './HeatCalendar';
import type { DayRow } from './model';

const today = '2026-11-18';
const response = mockToday(new Date('2026-11-18T08:00:00Z'));
const row: DayRow = {
  date: today,
  status: 'data',
  today: true,
  prod: 12,
  sold: 0,
  imp: 0,
  use: 0,
  chg: 0,
  dis: 0,
  clear: 16,
  outages: [],
  outageHours: 0,
};

function day(frames: TodayResponse = response) {
  return (
    <DayChart
      row={row}
      frames={frames}
      outages={row.outages}
      kwp={5}
      profile="export-sale"
      exp
      today={today}
      source="simulated"
      observedUntil={11.5}
    />
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

it('pins a keyboard-selected sample and exposes the tooltip through its description', () => {
  render(day());
  const chart = screen.getByRole('button', { name: /Inspect the power chart/ });
  fireEvent.keyDown(chart, { key: 'End' });
  fireEvent.keyDown(chart, { key: 'Enter' });
  const tooltip = screen.getByRole('tooltip');
  expect(chart).toHaveAttribute('aria-pressed', 'true');
  expect(chart).toHaveAttribute('aria-describedby', tooltip.id);
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  expect(tooltip).toHaveTextContent('11:30');
  expect(tooltip).toHaveTextContent('Clear sky (estimate)');
  expect(tooltip).toHaveTextContent('Synthetic data');
  expect(tooltip).not.toHaveTextContent('Home use');
  fireEvent.keyDown(chart, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('shows missing readings within the observation gap and clears the crosshair on unpin', () => {
  const view = render(day());
  const chart = screen.getByRole('button', { name: /Inspect the power chart/ });
  vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 240 } as DOMRect);
  fireEvent.click(chart, { clientX: 95 });
  const tooltip = screen.getByRole('tooltip');
  expect(tooltip).toHaveTextContent('09:30');
  expect(tooltip).toHaveTextContent('No telemetry in this interval');
  expect(within(tooltip).getAllByText('No data')).toHaveLength(4);
  expect(view.container.querySelector('.history-point')).toBeNull();
  fireEvent.click(chart, { clientX: 95 });
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(view.container.querySelector('.history-crosshair')).toBeNull();
});

it('leaves daily totals usable when the frames response is empty', () => {
  render(day({ ...response, frames: [], gaps: [] }));
  expect(screen.getByText('No intraday telemetry was recorded for this date.')).toBeInTheDocument();
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.queryByRole('button', { name: /Inspect the power chart/ })).toBeNull();
});

it('distinguishes calendar availability and uses the selected date as a keyboard entry point', () => {
  const rows: DayRow[] = [
    { ...row, date: '2026-11-15', status: 'before', today: false, sold: null, outageHours: null },
    { ...row, date: '2026-11-16', status: 'missing', today: false, sold: null, outageHours: null },
    { ...row, date: '2026-11-17', today: false, prod: 0 },
    row,
    { ...row, date: '2026-11-19', status: 'future', today: false, sold: null, outageHours: null },
  ];
  const onPick = vi.fn();
  render(
    <HeatCalendar
      rows={rows}
      year={2026}
      lang="en"
      exp
      selected="2026-11-17"
      kwp={5}
      tariff={2000}
      currency="toman"
      simulated
      onPick={onPick}
    />,
  );
  const zero = screen.getByRole('button', { name: /Recorded zero production/ });
  expect(zero).toHaveAttribute('aria-current', 'date');
  expect(zero).toHaveAttribute('tabindex', '0');
  fireEvent.focus(zero);
  expect(screen.getByRole('tooltip')).toHaveTextContent('0.0 kWh');
  expect(screen.getByRole('tooltip')).toHaveTextContent('Synthetic data');
  fireEvent.click(zero);
  expect(onPick).toHaveBeenCalledWith('2026-11-17');
  fireEvent.keyDown(zero, { key: 'ArrowLeft' });
  expect(screen.getByRole('tooltip')).toHaveTextContent('Daily production unavailable');
  expect(screen.getByRole('tooltip')).not.toHaveTextContent('kWh');
  fireEvent.focus(screen.getByRole('button', { name: /Before monitoring began/ }));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Before monitoring began');
  fireEvent.focus(screen.getByRole('button', { name: /Future date/ }));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Future date');
  fireEvent.focus(screen.getByRole('button', { name: /Partial day/ }));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Partial day');
});
