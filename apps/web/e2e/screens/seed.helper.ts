import { expect, type Page } from '@playwright/test';

// Seeds the data a screen test needs, through the same API the screens use.
// Use it for the starting state only: the behaviour under test is done in the UI.
// Synthetic data only.

/** Today as a civil date (YYYY-MM-DD), the day the seeded movements are dated. */
export const TODAY = new Date().toISOString().slice(0, 10);

/** The budget month that matches today, in the API's `YYYY-MM-15` form. */
export const CURRENT_BUDGET_MONTH = `${TODAY.slice(0, 7)}-15`;

/** Creates an active current account and returns its id. */
export async function createAccount(page: Page, name: string): Promise<string> {
  const response = await page.request.post('/api/v1/finance/accounts', {
    data: { name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { id: string }).id;
}

/** Finds a category of the household by its name, as the default categories name it. */
export async function findCategoryId(page: Page, name: string): Promise<string> {
  const response = await page.request.get('/api/v1/finance/categories/flat');
  expect(response.ok()).toBeTruthy();
  const categories = (await response.json()) as { id: string; name: string }[];
  const found = categories.find((c) => c.name === name);
  if (!found) throw new Error(`Categoria de teste «${name}» não existe no agregado.`);
  return found.id;
}

/** Records an expense today, either from an account or on a card. */
export async function recordExpense(
  page: Page,
  options: { categoryId: string; amount: string; description: string; accountId?: string; cardId?: string },
): Promise<void> {
  const response = await page.request.post('/api/v1/finance/transactions/expense', {
    data: { idempotencyKey: crypto.randomUUID(), ...options, currency: 'EUR', date: TODAY },
  });
  expect(response.ok(), `recordExpense: ${response.status()} ${await response.text()}`).toBeTruthy();
}

/** Records an income today into an account. */
export async function recordIncome(
  page: Page,
  options: { accountId: string; categoryId: string; amount: string; description: string },
): Promise<void> {
  const response = await page.request.post('/api/v1/finance/transactions/income', {
    data: { idempotencyKey: crypto.randomUUID(), ...options, currency: 'EUR', date: TODAY },
  });
  expect(response.ok()).toBeTruthy();
}

/** Sets the monthly limit of a category for the current month. */
export async function setBudgetLimit(page: Page, categoryId: string, amount: string): Promise<void> {
  const response = await page.request.put('/api/v1/finance/budgets/limits', {
    data: { month: CURRENT_BUDGET_MONTH, categoryId, currency: 'EUR', plannedAmount: amount },
  });
  expect(response.ok()).toBeTruthy();
}
