import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_SCENARIOS, scenarioInstant } from '@/api/demoScenarios';
import { mockLive } from '@/api/mock/live';
import { mockToday } from '@/api/mock/today';
import i18n from '@/i18n';
import { buildDayModel, liveNow } from './model';
import { banner } from './derive';
import { OutageBanner } from './OutageBanner';
import { OutagePlanner } from './OutagePlanner';

const scenario = DEMO_SCENARIOS['grid-outage'];
const instant = scenarioInstant(scenario);
const live = mockLive(instant, scenario);
const today = mockToday(instant, scenario);
const m = buildDayModel({
  date: today.date,
  profile: live.plant.profile,
  kwp: live.plant.peakPowerKw,
  capacityKwh: live.plant.batteryCapacityKwh,
  reservePct: live.plant.batteryReserveSocPct,
  simulated: true,
  frames: today.frames,
  gaps: today.gaps,
});
const ctx = {
  m,
  now: liveNow(m, live, scenario.hour),
  hour: scenario.hour,
  sched: { s: 16.5, e: 18.5 },
  typicalKw: null,
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

it('compares appliance choices with the remaining outage and preserves the actual warning', async () => {
  const user = userEvent.setup();
  render(<OutageBanner ctx={ctx} banner={banner(ctx, true)} />);
  await user.click(screen.getByRole('button', { name: /Simulate appliance/ }));
  expect(screen.getByText(/falls short by 6 min/)).toBeVisible();
  await user.click(screen.getByRole('switch', { name: /Computer/ }));
  expect(screen.getByText(/5 min to spare/)).toBeVisible();
  expect(screen.getByText('54 min')).toBeVisible();
  await user.click(screen.getByRole('switch', { name: /Kettle/ }));
  expect(screen.getByText(/exceeds the continuous/)).toBeVisible();
  await user.click(screen.getByText('Reset simulation'));
  expect(screen.getByText('3.00 kW')).toBeVisible();
  for (const item of screen.getAllByRole('switch', { checked: true })) await user.click(item);
  expect(screen.getByText(/Switch on an appliance/)).toBeVisible();
});

it('does not promise coverage without a future return time or known battery charge', () => {
  const { rerender } = render(<OutagePlanner ctx={ctx} end={null} />);
  expect(screen.getByText(/No upcoming return/)).toBeVisible();
  rerender(<OutagePlanner ctx={{ ...ctx, now: { ...ctx.now, soc: null } }} end={18.5} />);
  expect(screen.getByText(/needed to verify runtime/)).toBeVisible();
  expect(screen.queryByText(/to spare/)).toBeNull();
});
