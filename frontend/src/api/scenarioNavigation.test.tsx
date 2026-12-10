import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { AppRoutes } from '@/App';
import i18n from '@/i18n';
import { uiStore } from '@/settings/store';

vi.hoisted(() => vi.stubEnv('MODE', 'demo'));

function HistoryControls() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => void navigate(-1)}>Browser Back</button>
      <button onClick={() => void navigate(1)}>Browser Forward</button>
    </>
  );
}

it('gives explicit history entries precedence and keeps the resolved scenario in session storage', async () => {
  uiStore.setLang('en');
  await i18n.changeLanguage('en');
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/?scenario=sunny']}>
      <QueryClientProvider client={client}>
        <HistoryControls />
        <AppRoutes />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const select = screen.getByRole('button', { name: /^Demo scenario/ });
  expect(select).toHaveAttribute('data-scenario', 'sunny');
  expect(await screen.findByText(/^Selling to the grid/)).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'History' }));
  select.focus();
  await user.keyboard('{ArrowDown}{End}');
  expect(screen.getByRole('listbox')).toHaveFocus();
  expect(screen.getByRole('option', { name: 'Sunny day' })).toHaveAttribute('aria-selected', 'true');
  await user.keyboard('{Escape}');
  expect(select).toHaveFocus();
  expect(select).toHaveAttribute('aria-expanded', 'false');
  await user.keyboard('{ArrowDown}{End}{Enter}');
  expect(select).toHaveAttribute('data-scenario', 'night');
  await user.click(screen.getByRole('button', { name: 'Browser Back' }));
  expect(select).toHaveAttribute('data-scenario', 'sunny');
  expect(await screen.findByText(/^Selling to the grid/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Browser Forward' }));
  expect(select).toHaveAttribute('data-scenario', 'night');
  await waitFor(() => expect(client.getQueryData(['demo', 'night', 'live'])).toBeDefined());
  expect(sessionStorage.getItem('sunaryx-demo-scenario')).toBe('night');
  await user.click(screen.getByRole('link', { name: 'Live' }));
  expect(await screen.findByText('The sun is down')).toBeInTheDocument();
}, 15_000);
