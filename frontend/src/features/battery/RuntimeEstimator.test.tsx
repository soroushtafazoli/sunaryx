import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from '@/i18n';
import { uiStore } from '@/settings/store';
import { RuntimeEstimator } from './RuntimeEstimator';

const scenario = {
  socPct: 60,
  reservePct: 30,
  capacityKwh: 10,
  typicalKw: 1.5,
  maxOutputKw: 3,
  scheduledHours: 2,
  demo: true,
};

beforeEach(async () => {
  uiStore.setLang('en');
  await i18n.changeLanguage('en');
});

it('uses scenario equipment and configured load, supports hypothetical inputs, and resets the estimate', async () => {
  const user = userEvent.setup();
  render(<RuntimeEstimator {...scenario} />);
  const estimator = within(screen.getByRole('region', { name: 'Backup runtime estimator' }));
  const soc = estimator.getByRole('spinbutton', { name: /Simulated charge/ });
  const reserve = estimator.getByRole('spinbutton', { name: /Simulated reserve/ });
  expect(estimator.getByText('2.70 kWh')).toBeInTheDocument();
  expect(estimator.getByText('Insufficient', { exact: true })).toBeVisible();
  await user.click(estimator.getByRole('radio', { name: /Essential/ }));
  expect(estimator.getByText('Ready', { exact: true })).toBeVisible();
  await user.click(estimator.getByRole('radio', { name: /Heavy/ }));
  expect(estimator.getByText('Limited', { exact: true })).toBeVisible();
  expect(estimator.getByText('Estimated runtime').nextElementSibling).toHaveTextContent('—');
  await user.click(estimator.getByRole('radio', { name: /Custom/ }));
  await user.type(estimator.getByRole('spinbutton', { name: /Custom load/ }), '1.2');
  await user.clear(soc);
  await user.type(soc, '85');
  await user.clear(reserve);
  await user.type(reserve, '40');
  expect(estimator.getByText('4.05 kWh')).toBeVisible();
  expect(estimator.getByText(/Scenario baseline.*60%.*30%/)).toBeVisible();
  await user.click(estimator.getByRole('button', { name: 'Reset simulation' }));
  expect(soc).toHaveValue(60);
  expect(reserve).toHaveValue(30);
  expect(estimator.getByRole('radio', { name: /Typical/ })).toBeChecked();
  expect(estimator.getByText('2.70 kWh')).toBeVisible();
});

it('leaves unknown SoC blank until supplied explicitly and restores the unknown value on reset', async () => {
  const user = userEvent.setup();
  render(<RuntimeEstimator {...scenario} socPct={null} />);
  const soc = screen.getByRole('spinbutton', { name: /Simulated charge/ });
  expect(soc).toHaveValue(null);
  expect(screen.getByText('Unknown', { exact: true })).toBeVisible();
  await user.type(soc, '90');
  expect(screen.getByText('Ready', { exact: true })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Reset simulation' }));
  expect(soc).toHaveValue(null);
  expect(screen.getByText('Unknown', { exact: true })).toBeVisible();
});
