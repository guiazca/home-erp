import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount, loginAs } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { viewerPage } from './viewer.helper';

// Screen test: Seguidor de preços (PriceTrackingPage).
// Starts from an empty development database. The first user is created through the app's own
// registration. Synthetic data only: the names below are test values.
// Adding a product needs a real store page, so these tests cover the empty state and the read-only
// access of a member; the rest of the feature is covered by the API and unit tests.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de preços sintético',
  email: 'precos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const VIEWER = {
  email: 'leitor.precos.teste@example.com',
  password: 'palavra-passe-fake-leitor-123',
  displayName: 'Leitor sintético',
};

const EMPTY_STATE = 'Ainda não acompanha nenhum produto.';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o dono abre o Seguidor de preços pelo menu e vê o estado vazio', async ({ page }) => {
  await registerAccount(page, OWNER);
  await goToScreen(page, 'Seguidor de preços');

  await expect(page.getByRole('heading', { level: 1, name: 'Seguidor de preços' })).toBeVisible();
  await expect(page.getByText(EMPTY_STATE, { exact: true })).toBeVisible();
});

test('um leitor da casa abre o ecrã em modo de leitura', async ({ page, browser }) => {
  await loginAs(page, OWNER);
  const viewer = await viewerPage(page, browser, VIEWER);

  await goToScreen(viewer, 'Seguidor de preços');
  await expect(viewer.getByRole('heading', { level: 1, name: 'Seguidor de preços' })).toBeVisible();
  await expect(viewer.getByText(EMPTY_STATE, { exact: true })).toBeVisible();
});
