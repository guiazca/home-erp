import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Investimentos (InvestmentsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'investimentos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const PORTFOLIO = 'Carteira sintética';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o utilizador cria uma carteira e vê-a na lista', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Investimentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Investimentos' })).toBeVisible();
  await expect(page.getByText('Ainda não há carteiras.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há ativos.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Nova carteira', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(PORTFOLIO);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/investments/portfolios') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('cell', { name: new RegExp(PORTFOLIO) }).first()).toBeVisible();
  await expect(page.getByText('Ainda não há carteiras.', { exact: true })).toHaveCount(0);
});

test('quem só pode ler não vê ações de criar carteira nem de criar ativo', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Investimentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Investimentos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nova carteira', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Novo ativo', exact: true })).toHaveCount(0);
});

test('uma falha ao carregar as carteiras é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/investments/portfolios', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Investimentos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há carteiras.', { exact: true })).toHaveCount(0);
});
