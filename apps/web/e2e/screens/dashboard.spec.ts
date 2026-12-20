import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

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

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
}

test('sem contas, o dashboard diz como começar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(page.getByText('Criar a sua casa', { exact: true })).toBeVisible();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta' }).click(),
  ]);

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/dashboard/summary') && r.ok()), page.goto('/')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Comece por criar uma conta em “Contas”.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar o resumo é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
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
  await login(page);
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
