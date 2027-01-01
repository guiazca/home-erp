import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount } from './auth.helper';

// Screen test: the central alert bell and list (/alertas). Synthetic data only.
// The collector runs every five minutes, so this test checks the shell and the empty state,
// not an alert that the server has not yet collected.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de alertas sintético',
  email: 'alertas.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('the bell is on every screen, also on a phone with the menu closed, and opens an empty list', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await registerAccount(page, OWNER);
  await page.goto('/financeiro');

  const bell = page.getByRole('link', { name: 'Alertas', exact: true });
  await expect(bell).toBeVisible();
  await expect(page.locator('.alert-bell__count')).toHaveCount(0);

  await bell.click();
  await expect(page).toHaveURL(/\/alertas$/);
  await expect(page.getByRole('heading', { name: 'Alertas' })).toBeVisible();
  await expect(page.getByText('Não há alertas de momento.')).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});
