import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome } from './seed.helper';

// Screen test: Dashboard (DashboardPage, /financeiro).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names and amounts below are test values.
// The API calls in this file only set the starting state; what the test checks is what the screen shows.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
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

/** The card of the dashboard that has this title (stat cards and sections alike). */
function cardWithTitle(page: Page, title: string) {
  return page.locator('.card').filter({ has: page.getByText(title, { exact: true }) });
}

/** The section whose heading is the given level-2 title. */
function sectionTitled(page: Page, title: string) {
  return page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: title }) });
}

/** An ISO date (YYYY-MM-DD) the given number of days after today. */
function daysFromToday(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Creates a provider and a bill due in `daysAhead` days, through the API the other screens use; the starting state only. */
async function seedBillDueIn(page: Page, daysAhead: number, totalAmount: string): Promise<void> {
  const provider = await page.request.post('/api/v1/finance/providers', {
    data: { name: 'Fornecedor sintético do painel', serviceType: 'electricity', country: 'PT' },
  });
  expect(provider.ok()).toBeTruthy();
  const providerId = ((await provider.json()) as { id: string }).id;
  const bill = await page.request.post('/api/v1/finance/bills', {
    data: {
      providerId,
      periodStart: daysFromToday(-40),
      periodEnd: daysFromToday(-10),
      issueDate: daysFromToday(-5),
      dueDate: daysFromToday(daysAhead),
      totalAmount,
      currency: 'EUR',
    },
  });
  expect(bill.ok()).toBeTruthy();
}

/** Creates a benefit card with an opening balance through the API the benefit screen uses; the starting state only. */
async function seedBenefitCard(page: Page, name: string, openingBalance: string): Promise<void> {
  const response = await page.request.post('/api/v1/finance/benefit-cards', {
    data: { name, currency: 'EUR', country: 'PT', openingBalance, openingBalanceDate: TODAY },
  });
  expect(response.ok()).toBeTruthy();
}

/** Creates a credit card closing on day 25 and due on day 8; the starting state only. */
async function seedCreditCard(page: Page, name: string): Promise<string> {
  const response = await page.request.post('/api/v1/finance/cards', {
    data: { name, currency: 'EUR', closingDay: 25, dueDay: 8, creditLimit: '1000.00' },
  });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { id: string }).id;
}

const TODAY = new Date().toISOString().slice(0, 10);

test('sem contas, o dashboard diz como começar e não mostra totais', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Dashboard');

  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Comece por criar uma conta em “Contas”.', { exact: true })).toBeVisible();
  await expect(page.getByText('Saldo total', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Próximos 30 dias' })).toHaveCount(0);
});

test('com movimentos, mostra saldo, receitas, despesas, resultado e maiores categorias do mês', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const accountId = await createAccount(page, 'Conta corrente sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  const salary = await findCategoryId(page, 'Salário');
  await recordIncome(page, { accountId, categoryId: salary, amount: '1500.00', description: 'Salário sintético' });
  await recordExpense(page, { accountId, categoryId: groceries, amount: '200.00', description: 'Compras sintéticas' });

  // A full load: the summary was already cached by the entry screen, before these movements existed.
  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);

  // Balance of the asset accounts: 1500 - 200.
  await expect(cardWithTitle(page, 'Saldo total')).toContainText(/1[\s\u00a0\u202f]300,00\s*€/);
  await expect(cardWithTitle(page, 'Receitas do mês')).toContainText(/1[\s\u00a0\u202f]500,00\s*€/);
  await expect(cardWithTitle(page, 'Despesas do mês')).toContainText(/200,00\s*€/);
  await expect(cardWithTitle(page, 'Resultado do mês')).toContainText(/1[\s\u00a0\u202f]300,00\s*€/);
  await expect(cardWithTitle(page, 'Despesas do mês')).toContainText('Transferências não contam');

  const topCategories = sectionTitled(page, 'Maiores categorias do mês');
  await expect(topCategories.getByRole('row').filter({ hasText: 'Supermercado' })).toContainText(/200,00\s*€/);

  // Nothing is committed for the next 30 days, so the list says so.
  await expect(page.getByRole('heading', { level: 2, name: 'Próximos 30 dias' })).toBeVisible();
  await expect(page.getByText('Nada comprometido nos próximos 30 dias.', { exact: true })).toBeVisible();
  // And there is no cards table while no card exists.
  await expect(sectionTitled(page, 'Cartões')).toHaveCount(0);
});

test('uma falha ao carregar o resumo é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/dashboard/summary*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/financeiro');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toHaveCount(0);
});

test('uma fatura de serviço a vencer nos 30 dias entra em «Próximos 30 dias» com o total', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedBillDueIn(page, 10, '120.00');

  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  const upcoming = sectionTitled(page, 'Próximos 30 dias');
  // The total of the window is shown as a badge next to the title.
  await expect(upcoming.getByText(/120,00\s*€/).first()).toBeVisible();
  await expect(upcoming.getByRole('row').filter({ hasText: 'Fatura de serviço' })).toContainText(/120,00\s*€/);
  await expect(upcoming.getByText('Nada comprometido nos próximos 30 dias.', { exact: true })).toHaveCount(0);
});

test('um cartão alimentação entra no dashboard fora do saldo e leva a Cartões alimentação', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  // The total balance before the benefit card exists: the card must not change it.
  const totalBefore = await cardWithTitle(page, 'Saldo total').textContent();
  expect(totalBefore).toMatch(/€/);

  await seedBenefitCard(page, 'Cartão alimentação sintético', '80.00');

  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  const benefit = cardWithTitle(page, 'Cartões alimentação EUR');
  await expect(benefit).toContainText(/80,00\s*€/);
  await expect(cardWithTitle(page, 'Saldo total')).toHaveText(totalBefore ?? '');

  await benefit.getByRole('link', { name: 'Não incluído no saldo', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cartões alimentação' })).toBeVisible();
});

test('um cartão de crédito com compra mostra fecho, vencimento e dívida na secção Cartões', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const cardId = await seedCreditCard(page, 'Cartão de crédito sintético');
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordExpense(page, { cardId, categoryId: groceries, amount: '45.00', description: 'Compra sintética no cartão' });

  await page.goto('/');
  await goToScreen(page, 'Dashboard');
  const cards = sectionTitled(page, 'Cartões');
  const row = cards.getByRole('row').filter({ hasText: 'Cartão de crédito sintético' });
  await expect(row).toContainText('Cartão de crédito sintético');
  await expect(row).toContainText(/45,00\s*€/);
  await expect(row).toContainText('Dívida total: 45,00 €');
  await expect(cards.getByRole('columnheader', { name: 'Em aberto', exact: true })).toBeVisible();
  await expect(cards.getByRole('columnheader', { name: 'Vencimento', exact: true })).toBeVisible();
});

test('no ecrã estreito, Escape dentro do menu fecha-o e devolve o foco ao botão «Menu»', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.setViewportSize({ width: 480, height: 800 });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  await toggle.click();
  const nav = page.getByRole('navigation', { name: 'Principal', exact: true });
  await expect(nav).toBeVisible();
  // Escape is read inside the menu: the keyboard user moves into it first.
  await page.keyboard.press('Tab');
  await expect(nav.getByRole('link').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
});
