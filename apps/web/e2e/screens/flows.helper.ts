import { expect, type Locator, type Page } from '@playwright/test';

// Screen-level steps shared by journey-style tests: each one drives the app's own screens and
// waits for the API to answer before moving on. Synthetic data only. The screen specs keep their
// own detailed assertions; these helpers only do what a user does, so a journey can chain them.

export type ExpenseInput = {
  description: string;
  amount: string;
  categoryId: string;
  accountId: string;
};

export type IncomeInput = {
  description: string;
  amount: string;
  categoryId: string;
  accountId: string;
};

/**
 * Creates an account on the accounts screen and resolves with its id. The id is read back
 * from the API, because the screen does not show it.
 */
export async function createAccountOnScreen(page: Page, name: string, institution: string): Promise<string> {
  await page.goto('/contas');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(name);
  await page.getByLabel('Instituição', { exact: true }).fill(institution);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/accounts') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Ativos' })).toBeVisible();
  return accountIdByName(page, name);
}

/** Looks up an account of the household by its name. Fails the test if it does not exist. */
export async function accountIdByName(page: Page, name: string): Promise<string> {
  const response = await page.request.get('/api/v1/finance/accounts');
  expect(response.ok()).toBeTruthy();
  const accounts = (await response.json()) as { id: string; name: string }[];
  const found = accounts.find((a) => a.name === name);
  expect(found, `conta «${name}» deve existir`).toBeTruthy();
  return found!.id;
}

/** Records an expense on the transactions screen and returns the list row that shows it. */
export async function recordExpenseOnScreen(page: Page, input: ExpenseInput): Promise<Locator> {
  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();
  await page.getByLabel('Valor', { exact: true }).fill(input.amount);
  await page.getByLabel('Descrição', { exact: true }).fill(input.description);
  await page.getByLabel('Categoria', { exact: true }).selectOption(input.categoryId);
  await page.getByLabel('Pago com', { exact: true }).selectOption(input.accountId);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/transactions/expense') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toHaveCount(0);
  return page.getByRole('row').filter({ hasText: input.description });
}

/** Records an income on the transactions screen and returns the list row that shows it. */
export async function recordIncomeOnScreen(page: Page, input: IncomeInput): Promise<Locator> {
  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Receita', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova receita', exact: true })).toBeVisible();
  await page.getByLabel('Valor', { exact: true }).fill(input.amount);
  await page.getByLabel('Descrição', { exact: true }).fill(input.description);
  await page.getByLabel('Categoria', { exact: true }).selectOption(input.categoryId);
  await page.getByLabel('Conta', { exact: true }).selectOption(input.accountId);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/transactions/income') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Nova receita', exact: true })).toHaveCount(0);
  return page.getByRole('row').filter({ hasText: input.description });
}

/** The first category of the household with this name, read from the API. */
export async function categoryIdByName(page: Page, name: string): Promise<string> {
  const response = await page.request.get('/api/v1/finance/categories/flat');
  expect(response.ok()).toBeTruthy();
  const categories = (await response.json()) as { id: string; name: string }[];
  const found = categories.find((c) => c.name === name);
  expect(found, `categoria «${name}» deve existir`).toBeTruthy();
  return found!.id;
}
