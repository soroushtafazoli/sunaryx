import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import i18n from './i18n';
import { uiStore } from './settings/store';
import { fakeApi, jsonResponse } from './test/fakeApi';
import type { FakeApi } from './test/fakeApi';

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

let api: ReturnType<typeof fakeApi> & FakeApi;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-18T08:00:00Z')); // 11:30 in Tehran
  localStorage.clear();
  uiStore.setLang('en');
  uiStore.setProfile('export-sale');
  uiStore.setSkyOverride(null);
  await i18n.changeLanguage('en');
  api = fakeApi();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string, init?: RequestInit) => api.fetch(String(url), init)),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('history page', () => {
  it('shows the month: headline numbers from the daily records, the bars and the calendar', async () => {
    renderApp('/history');
    expect(await screen.findByText('Sold to grid')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'History' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'November 2026' })).toBeInTheDocument();
    expect(screen.getByText('Estimated income', { selector: '.kpi .k' })).toBeInTheDocument();
    expect(screen.getByText('approx.')).toBeInTheDocument(); // the demo tariff is unconfirmed
    // one bar per monitored day of November so far, the calendar and the table
    const bars = document.querySelectorAll('.cols button.col');
    expect(bars.length).toBe(18);
    expect(screen.getByText('Sun calendar 2026')).toBeInTheDocument();
    expect(screen.getByText('Month by month')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled(); // already at the current month
  });

  it('drills from a bar into that day and shows its power curve', async () => {
    const user = userEvent.setup();
    renderApp('/history');
    await screen.findByText('Sold to grid');
    const bars = document.querySelectorAll<HTMLButtonElement>('.cols button.col');
    await user.click(bars[bars.length - 2]!); // yesterday
    expect(await screen.findByRole('heading', { level: 2, name: 'Tue, 17 Nov 2026' })).toBeInTheDocument();
    expect(await screen.findByText('Power through the day')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.d-area')?.getAttribute('d')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Day' })).toHaveAttribute('aria-pressed', 'true');
    expect(api.calls.some((c) => c.startsWith('GET /frames?date=2026-11-17'))).toBe(true);
  });

  it('steps back a period and explains a day the cloud had no record for', async () => {
    const user = userEvent.setup();
    renderApp('/history?period=day&date=2026-10-09');
    expect(await screen.findByText(/No data reached the cloud for this day/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Sat, 10 Oct 2026' })).toBeInTheDocument();
  });

  it('offers the period as a CSV download', async () => {
    renderApp('/history');
    await screen.findByText('Sold to grid');
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  });

  it.each([
    ['simulator', '0.00 kWh'],
    ['solarman-cloud', 'No data'],
  ] as const)('handles a zero live export from the %s HTTP source', async (source, expected) => {
    vi.setSystemTime(new Date('2026-11-18T02:00:00Z')); // before sunrise in Tehran
    api = fakeApi(source);
    renderApp('/history?period=day&metric=export');
    expect(await screen.findByText(expected, { selector: '.metric-day strong' })).toBeInTheDocument();
  });

  it('switches chart units, keeps production comparisons contextual and preserves the metric when drilling down', async () => {
    const user = userEvent.setup();
    renderApp('/history');
    const chart = within(screen.getByRole('region', { name: 'Historical metrics' }));
    const metric = await chart.findByRole('combobox', { name: 'Chart metric' });
    expect(await chart.findByText('Clear-sky model')).toBeVisible();
    await user.selectOptions(metric, 'export');
    expect(chart.getByRole('heading', { name: 'Grid export' })).toBeVisible();
    expect(chart.getByText('kWh', { selector: '.gl.base span' })).toBeVisible();
    expect(chart.queryByText('Clear-sky model')).not.toBeInTheDocument();
    await user.selectOptions(metric, 'income');
    expect(chart.getByText('toman', { selector: '.gl.base span' })).toBeVisible();
    expect(chart.getByText(/assumed rate of 5,500/)).toBeVisible();
    const bar = chart
      .getAllByRole('button')
      .find((button) => /Estimated income.*toman/.test(button.ariaLabel ?? ''));
    expect(bar).toBeDefined();
    await user.click(bar!);
    expect(metric).toHaveValue('income');
    expect(screen.getByRole('button', { name: 'Day' })).toHaveAttribute('aria-pressed', 'true');
    expect(chart.queryByText('Power through the day')).not.toBeInTheDocument();
    await user.selectOptions(metric, 'outage');
    expect(chart.getByRole('heading', { name: 'Outage duration' })).toBeVisible();
  });
});

describe('battery page', () => {
  it('shows the charge now, readiness, the week chart and the outage history', async () => {
    renderApp('/battery');
    expect(await screen.findByText('Battery now')).toBeInTheDocument();
    expect(screen.getByText('Estimated runtime at current charge')).toBeInTheDocument();
    expect(screen.getByText('Battery charge, last 7 days')).toBeInTheDocument();
    expect(await screen.findByText('Outage history')).toBeInTheDocument();
    // the demo schedule (16:30–18:30) is checked against the battery
    expect(screen.getByText('Next scheduled outage')).toBeInTheDocument();
    expect(await screen.findByText(/At current charge, about/)).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('.orow:not(.th)').length).toBeGreaterThan(3));
  });

  it('shows only the latest outages until asked for all', async () => {
    const user = userEvent.setup();
    renderApp('/battery');
    const more = await screen.findByRole('button', { name: /Show all/ });
    expect(document.querySelectorAll('.orow:not(.th)').length).toBe(7);
    await user.click(more);
    expect(document.querySelectorAll('.orow:not(.th)').length).toBeGreaterThan(7);
    expect(screen.getByRole('button', { name: 'Show fewer' })).toBeInTheDocument();
  });
});

describe('devices page', () => {
  it('shows the inverter, battery and data logger and lists the alarms as events', async () => {
    renderApp('/devices');
    expect(await screen.findByText('Inverter')).toBeInTheDocument();
    expect(screen.getByText('Data logger')).toBeInTheDocument();
    expect(await screen.findByText('045 CT Error')).toBeInTheDocument();
    expect(screen.getByText('PV strings')).toBeInTheDocument();
    expect(screen.getByText('Grid voltage')).toBeInTheDocument();
    // no serial numbers or network names on screen
    expect(document.body.textContent).not.toMatch(/SH10|MAC/);
  });

  it('acknowledges an alarm on the server', async () => {
    const user = userEvent.setup();
    renderApp('/devices');
    const evs = await screen.findByText('045 CT Error');
    const row = evs.closest('.ev') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() =>
      expect(api.calls.some((c) => c.startsWith('POST /alarms/a3/acknowledge'))).toBe(true),
    );
    expect(screen.getByRole('region', { name: 'Current status unknown' })).toContainElement(row);
  });

  it('filters the events', async () => {
    const user = userEvent.setup();
    renderApp('/devices');
    await screen.findByText('045 CT Error');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'grid');
    expect(screen.queryByText('045 CT Error')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Grid outage/).length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Severity' }), 'fault');
    expect(
      within(screen.getByRole('region', { name: 'Event history' })).getByText(/No events match/),
    ).toBeVisible();
  });
});

describe('settings page', () => {
  it('saves a changed tariff to the server at once', async () => {
    const user = userEvent.setup();
    renderApp('/settings');
    const tariff = await screen.findByLabelText('Feed-in tariff');
    expect(tariff).toHaveValue(5500);
    await user.clear(tariff);
    await user.type(tariff, '6000');
    await user.tab();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.puts).toHaveLength(1);
    expect(api.puts[0]).toMatchObject({ tariff: { pricePerKwh: 6000, currency: 'IRT', isConfirmed: false } });
  });

  it('ignores an out-of-range reserve and keeps the saved value', async () => {
    const user = userEvent.setup();
    renderApp('/settings');
    const reserve = await screen.findByLabelText('Battery reserve');
    await user.clear(reserve);
    await user.type(reserve, '95');
    await user.tab();
    expect(reserve).toHaveValue(20);
    expect(api.puts).toHaveLength(0);
  });

  it('confirms the tariff and the outage schedule with switches', async () => {
    const user = userEvent.setup();
    renderApp('/settings');
    await screen.findByLabelText('Feed-in tariff');
    await user.click(screen.getByRole('checkbox', { name: /This is my contract rate/ }));
    await waitFor(() => expect(api.puts).toHaveLength(1));
    expect(api.puts[0]).toMatchObject({ tariff: { isConfirmed: true } });
    await user.click(screen.getByRole('checkbox', { name: /I have a daily outage/ }));
    await waitFor(() => expect(api.puts).toHaveLength(2));
    expect(api.puts[1]).toMatchObject({ outageSchedule: { enabled: false } });
  });

  it('applies each part of a 24-hour schedule and shows its next-day end', async () => {
    const user = userEvent.setup();
    renderApp('/settings');
    await user.selectOptions(await screen.findByLabelText('Start hour (24-hour clock)'), '22');
    await user.selectOptions(screen.getByLabelText('Start minute'), '45');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Duration' }), '3');
    expect(await screen.findByText(/22:45–01:45 next day/)).toBeVisible();
    expect(api.puts.at(-1)).toMatchObject({
      outageSchedule: { enabled: true, start: '22:45:00', durationMinutes: 180 },
    });
  });

  it('shows the data source as set on the server, never secrets', async () => {
    renderApp('/settings');
    await screen.findByText('Data source');
    expect(screen.getByRole('radio', { name: /Simulator/ })).toBeChecked();
    expect(screen.getByText(/never shown on this page/)).toBeInTheDocument();
  });

  it('keeps the previous private tariff and reports a failed save', async () => {
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? Promise.resolve(jsonResponse({ title: 'Settings unavailable' }, 503))
        : api.fetch(url, init),
    );
    const user = userEvent.setup();
    renderApp('/settings');
    const tariff = await screen.findByLabelText('Feed-in tariff');
    await user.clear(tariff);
    await user.type(tariff, '6500{Enter}');
    expect(await screen.findByText('Settings unavailable')).toBeVisible();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    expect(tariff).toHaveValue(5500);
  });
});
