import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import i18n from './i18n';
import { uiStore } from './settings/store';
import { fakeApi, jsonResponse } from './test/fakeApi';

function renderApp(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-18T08:00:00Z'));
  localStorage.clear();
  uiStore.setLang('fa');
  uiStore.setSkyOverride(null);
  await i18n.changeLanguage('fa');
  const api = fakeApi();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string, init?: RequestInit) => api.fetch(String(url), init)),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('app shell', () => {
  it('starts in Persian, right-to-left, with the header nav', async () => {
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'منوی اصلی' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['زنده', 'تاریخچه', 'باتری و پشتیبان', 'دستگاه‌ها و هشدارها']);
    expect(within(nav).getByRole('link', { name: 'زنده' })).toHaveAttribute('aria-current', 'page');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(document.documentElement).toHaveAttribute('lang', 'fa');
    expect(document.getElementById('zen')).toHaveAttribute('data-sky');
    expect(await screen.findByText('Sunaryx', { selector: '.brand span' })).toBeInTheDocument();
  });

  it('shows the live snapshot from GET /api/v1/live with Persian digits', async () => {
    renderApp();
    // the hero shows today's production in kW and the grid chip says the plant is selling
    expect(await screen.findByText(/در حال فروش به شبکه/)).toBeInTheDocument();
    expect(screen.getByText(/در حال تولید/)).toBeInTheDocument();
    expect(screen.getByText('تولید امروز')).toBeInTheDocument();
    expect(screen.getAllByText(/[۰-۹]+٪/).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 1, name: 'نمای زنده' })).toBeInTheDocument();
    expect(document.title).toBe('نمای زنده · Sunaryx');
  });

  it('switches to English and left-to-right without reloading, and keeps the choice', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole('button', { name: 'EN' }));
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Live', 'History', 'Battery & backup', 'Devices & alerts']);
    expect(await screen.findByText(/^Selling to the grid/)).toBeInTheDocument();
    expect(localStorage.getItem('sunaryx-z-lang')).toBe('en');
    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('navigates between the routes with the header nav', async () => {
    const user = userEvent.setup();
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'منوی اصلی' });
    await user.click(within(nav).getByRole('link', { name: 'تاریخچه' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'تاریخچه' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'تاریخچه' })).toHaveAttribute('aria-current', 'page');
    await user.click(within(nav).getByRole('link', { name: 'باتری و پشتیبان' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'باتری و پشتیبان' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /تنظیمات/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'تنظیمات' })).toBeInTheDocument();
  });

  it('renders a not-found page for unknown routes', async () => {
    renderApp('/nope');
    expect(await screen.findByRole('heading', { level: 1, name: 'صفحه پیدا نشد' })).toBeInTheDocument();
  });

  it('shows a private error and leaves telemetry unavailable when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    renderApp();
    expect(await screen.findByRole('alert')).toHaveTextContent('بارگذاری داده‌ها ممکن نشد.');
    expect(document.querySelector('.sync')).toHaveAttribute('data-state', 'offline');
    expect(document.querySelector('.sync')).toHaveTextContent('API خصوصی');
    expect(screen.queryByText(/در حال فروش به شبکه/)).not.toBeInTheDocument();
  });

  it('shows an error with retry when the API answers with a failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ title: 'Boom', status: 500 }, 500)));
    renderApp();
    expect(await screen.findByRole('alert')).toHaveTextContent('بارگذاری داده‌ها ممکن نشد.');
  });
});
