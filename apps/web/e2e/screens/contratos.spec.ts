import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Contratos (ContractsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the provider and contract names are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'contratos.teste@example.com',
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

test('o utilizador cria um fornecedor e vê o aviso para criar contrato', async ({ page }) => {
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

  await page.goto('/contratos');
  await expect(page.getByRole('heading', { level: 1, name: 'Contratos' })).toBeVisible();
  // With no provider yet, the provider panel is open and the empty state asks for one first.
  await expect(page.getByText('Crie primeiro um fornecedor.', { exact: true })).toBeVisible();

  await page.getByLabel('Nome do novo fornecedor').fill(PROVIDER);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/providers') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click(),
  ]);
  await expect(page.getByText(PROVIDER, { exact: false }).first()).toBeVisible();
  await expect(page.getByText('0 contrato(s) · 0 fatura(s)', { exact: true })).toBeVisible();
});

test('uma falha ao carregar os contratos é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/contracts', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/contratos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há contratos.', { exact: true })).toHaveCount(0);
});
