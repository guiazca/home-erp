import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Transações → formulários de despesa e de receita (ExpenseForm, IncomeForm, FormShell).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.
// Not run yet: the owner runs the whole Playwright suite at the end of the work.
// Submission paths (409 "resultado incerto", network error) need accounts and categories
// and are not covered here.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'formularios.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

let accountCreated = false;

test.beforeAll(() => {
  resetDevelopmentDatabase();
  accountCreated = false;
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

async function registerAndOpenTransactions(page: Page) {
  // The account is created once per file: registering the same email again gets 409.
  if (accountCreated) {
    await login(page);
  } else {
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
    accountCreated = true;
  }

  await page.goto('/transacoes');
  await expect(page.getByRole('heading', { level: 1, name: 'Transações' })).toBeVisible();
}

test('o formulário de despesa mostra os campos e os botões de guardar e de receita', async ({ page }) => {
  await registerAndOpenTransactions(page);

  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();
  // Without an account chosen, the amount label has no currency suffix.
  await expect(page.getByLabel('Valor', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Descrição', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Categoria', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Pago com', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Data', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Estabelecimento', { exact: true })).toBeVisible();
  await expect(page.getByPlaceholder('Opcional', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resultado incerto', exact: true })).toHaveCount(0);

  // The "Pago com" and "Categoria" selects start on the placeholder option.
  await expect(page.getByLabel('Categoria', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Pago com', { exact: true })).toHaveValue('');
});

test('trocar de despesa para receita mostra o formulário de receita, sem o campo de estabelecimento', async ({ page }) => {
  await registerAndOpenTransactions(page);

  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Receita', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova receita', exact: true })).toBeVisible();
  await expect(page.getByLabel('Conta', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Pago com', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Estabelecimento', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeVisible();
});
