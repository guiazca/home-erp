import { expect, test } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';

// Screen test: Dashboard (DashboardPage, /).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'dashboard.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('sem contas, o dashboard diz como começar', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/dashboard/summary') && r.ok()), page.goto('/')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Comece por criar uma conta em “Contas”.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar o resumo é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/dashboard/summary*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);
});

test('com uma conta, o dashboard deixa de pedir para criar conta', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // Create a current account through the API the page itself uses; the session cookie is shared.
  const created = await page.request.post('/api/v1/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(created.ok()).toBeTruthy();

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/dashboard/summary') && r.ok()), page.goto('/')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Próximos 30 dias' })).toBeVisible();
});
