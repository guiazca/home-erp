import type { Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome, TODAY } from './seed.helper';

// Screen test: the Dashboard filters (DashboardPage, /): month, account, category and currency,
// and the month-end balance evolution. Added after the dashboard's own screen test, so it has its own
// file and its own reset: the amounts below are the only movements in the database.
// The movements are the starting state (API); every filter is changed on the screen. Synthetic data only.
//
// Starting state (this month): account A +1 000,00 salary −200,00 groceries; account B +300,00 salary
// −50,00 restaurants. Totals: income 1 300,00 €, expenses 250,00 €, balance 1 050,00 €.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de filtros',
  household: 'Agregado de filtros sintético',
  email: 'dashboard.filtros@example.com',
  password: 'palavra-passe-de-teste-123',
};

const ACCOUNT_A = 'Conta A do painel';
const ACCOUNT_B = 'Conta B do painel';
const ACCOUNT_USD = 'Conta em dólares do painel';

let accountReady = false;

/**
 * Creates the starting state once, before any test: the movements the amounts below depend on.
 * Every test then starts from the same data, so each one can run alone with `--grep`.
 */
test.beforeAll(async ({ browser }) => {
  resetDevelopmentDatabase();
  accountReady = false;
  const context = await browser.newContext({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
  const page = await context.newPage();
  await adminPage(page);
  const accountA = await createAccount(page, ACCOUNT_A);
  const accountB = await createAccount(page, ACCOUNT_B);
  const salary = await findCategoryId(page, 'Salário');
  const groceries = await findCategoryId(page, 'Supermercado');
  const restaurants = await findCategoryId(page, 'Restaurantes');
  await recordIncome(page, { accountId: accountA, categoryId: salary, amount: '1000.00', description: 'Salário A sintético' });
  await recordExpense(page, { accountId: accountA, categoryId: groceries, amount: '200.00', description: 'Compras A sintéticas' });
  await recordIncome(page, { accountId: accountB, categoryId: salary, amount: '300.00', description: 'Salário B sintético' });
  await recordExpense(page, { accountId: accountB, categoryId: restaurants, amount: '50.00', description: 'Jantar B sintético' });
  await context.close();
});

/** Registers the household once per file, then logs in on later tests. */
async function adminPage(page: Page) {
  if (accountReady) {
    await loginAs(page, ACCOUNT);
  } else {
    await registerAccount(page, ACCOUNT);
    accountReady = true;
  }
}

/** The dashboard card whose label starts with the given text (for example «Receitas do mês»). */
function statCard(page: Page, label: string) {
  return page.locator('.card').filter({ has: page.locator('.stat__label', { hasText: label }) });
}

/** The option of a filter select whose text contains the given name. */
async function optionValue(page: Page, selectId: string, text: string): Promise<string> {
  const value = await page.locator(`#${selectId} option`, { hasText: text }).first().getAttribute('value');
  expect(value, `opção «${text}» em #${selectId}`).toBeTruthy();
  return value!;
}

test('o filtro de conta mostra só os movimentos dessa conta; «Limpar» devolve o total', async ({ page }) => {
  await adminPage(page);
  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  await expect(statCard(page, 'Saldo total')).toContainText(/1[\s\u00a0]050,00\s*€/);
  await expect(statCard(page, 'Receitas do mês')).toContainText(/1[\s\u00a0]300,00\s*€/);
  await expect(statCard(page, 'Despesas do mês')).toContainText(/250,00\s*€/);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('accountId=') && r.ok()),
    page.getByLabel('Conta', { exact: true }).selectOption(await optionValue(page, 'dash-account', ACCOUNT_A)),
  ]);
  await expect(statCard(page, 'Receitas do mês')).toContainText(/1[\s\u00a0]000,00\s*€/);
  await expect(statCard(page, 'Despesas do mês')).toContainText(/200,00\s*€/);
  // The balance is a position today, not a flow: the account filter scopes the flows and categories only.
  await expect(statCard(page, 'Saldo total')).toContainText(/1[\s\u00a0]050,00\s*€/);

  await page.getByRole('button', { name: 'Limpar conta e categoria', exact: true }).click();
  await expect(page.getByLabel('Conta', { exact: true })).toHaveValue('');
  await expect(statCard(page, 'Receitas do mês')).toContainText(/1[\s\u00a0]300,00\s*€/);
  await expect(statCard(page, 'Saldo total')).toContainText(/1[\s\u00a0]050,00\s*€/);
});

test('o filtro de categoria mostra só as despesas dessa categoria', async ({ page }) => {
  await adminPage(page);
  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  await expect(statCard(page, 'Despesas do mês')).toContainText(/250,00\s*€/);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('categoryId=') && r.ok()),
    page.getByLabel('Categoria', { exact: true }).selectOption(await optionValue(page, 'dash-category', 'Restaurantes')),
  ]);
  await expect(statCard(page, 'Despesas do mês')).toContainText(/50,00\s*€/);
  await expect(statCard(page, 'Despesas do mês')).not.toContainText(/250,00\s*€/);

  // The clear button resets the category too.
  await page.getByRole('button', { name: 'Limpar conta e categoria', exact: true }).click();
  await expect(page.getByLabel('Categoria', { exact: true })).toHaveValue('');
  await expect(statCard(page, 'Despesas do mês')).toContainText(/250,00\s*€/);
});

test('um mês sem movimentos mostra zero; «Mês em curso» volta ao mês atual', async ({ page }) => {
  await adminPage(page);
  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  await expect(statCard(page, 'Receitas do mês')).toContainText(/1[\s\u00a0]300,00\s*€/);
  // The month control only shows the way back when a month is chosen.
  await expect(page.getByRole('button', { name: 'Mês em curso', exact: true })).toHaveCount(0);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('month=2020-01') && r.ok()),
    page.getByLabel('Mês', { exact: true }).fill('2020-01'),
  ]);
  await expect(statCard(page, 'Receitas do mês')).toContainText(/0,00\s*€/);
  await expect(statCard(page, 'Despesas do mês')).toContainText(/0,00\s*€/);

  await page.getByRole('button', { name: 'Mês em curso', exact: true }).click();
  // The current month is the empty filter: the month control shows nothing and the button goes away.
  await expect(page.getByLabel('Mês', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Mês em curso', exact: true })).toHaveCount(0);
  await expect(statCard(page, 'Receitas do mês')).toContainText(/1[\s\u00a0]300,00\s*€/);
});

test('a evolução dos saldos mostra o fim de cada mês da moeda, com os valores numa tabela', async ({ page }) => {
  await adminPage(page);
  await page.goto('/');
  await goToScreen(page, 'Dashboard');

  const evolution = page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'Evolução dos saldos (fim de cada mês)' }) });
  await expect(evolution).toBeVisible();
  // The chart is an image with the summary as its name: currency, first and last month.
  await expect(evolution.getByRole('img', { name: /^Saldo de EUR, de .+ a .+, no fim de cada mês\.$/ })).toBeVisible();

  await evolution.getByText('Ver valores em tabela', { exact: true }).click();
  await expect(evolution.getByRole('table')).toContainText(/1[\s\u00a0]050,00\s*€/);
});

test('com uma conta em dólares, o filtro de moeda mostra só essa moeda', async ({ page }) => {
  await adminPage(page);
  const usd = await page.request.post('/api/v1/finance/accounts', {
    data: { name: ACCOUNT_USD, kind: 'ASSET', type: 'CHECKING', currency: 'USD' },
  });
  expect(usd.ok()).toBeTruthy();
  const usdId = ((await usd.json()) as { id: string }).id;
  const salary = await findCategoryId(page, 'Salário');
  const income = await page.request.post('/api/v1/finance/transactions/income', {
    data: {
      idempotencyKey: crypto.randomUUID(),
      accountId: usdId,
      categoryId: salary,
      amount: '40.00',
      currency: 'USD',
      date: TODAY,
      description: 'Salário em dólares sintético',
    },
  });
  expect(income.ok(), `income USD: ${income.status()} ${await income.text()}`).toBeTruthy();

  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  // The currency filter only chooses what is shown: it does not add the currencies together.
  await page.getByLabel('Moeda', { exact: true }).selectOption('USD');
  await expect(statCard(page, 'Saldo total')).toContainText(/40,00/);
  await expect(statCard(page, 'Saldo total')).not.toContainText(/1[\s\u00a0]050,00/);
});

test('a evolução dos últimos 6 meses mostra receitas e despesas por mês, em gráfico acessível e tabela', async ({ page }) => {
  await adminPage(page);
  await page.goto('/');
  await goToScreen(page, 'Dashboard');

  const trend = page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: 'Evolução dos últimos 6 meses' }) });
  await expect(trend).toBeVisible();
  // One figure per currency: the EUR chart is the one with this summary.
  const figure = trend
    .locator('figure')
    .filter({ has: page.getByRole('img', { name: /^Receitas e despesas de EUR, de .+ a .+, por mês\.$/ }) });
  await expect(figure).toBeVisible();

  await figure.locator('summary', { hasText: 'Ver valores em tabela' }).click();
  // The current month: 1 300,00 € of income and 250,00 € of expense, as the starting state has them.
  await expect(figure.getByRole('table')).toContainText(/1[\s\u00a0]300,00\s*€/);
  await expect(figure.getByRole('table')).toContainText(/250,00\s*€/);
});
