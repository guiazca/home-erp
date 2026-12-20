import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Contas de serviços (UtilitiesPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the provider name is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'servicos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const PROVIDER = 'Fornecedor sintético';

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

test('o utilizador cria um fornecedor e vê as suas faturas vazias', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta' }).click(),
  ]);

  await page.goto('/servicos');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas de serviços' })).toBeVisible();
  await expect(page.getByText('Ainda não há fornecedores.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo fornecedor', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(PROVIDER);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/providers') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: PROVIDER })).toBeVisible();
  await expect(page.getByText('Ainda não há faturas deste fornecedor.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar os fornecedores é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/providers', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/servicos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há fornecedores.', { exact: true })).toHaveCount(0);
});
