import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome } from './seed.helper';

// Screen test: Dashboard (DashboardPage, /).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names and amounts below are test values.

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

/** The card of the dashboard that has this title (stat cards and sections alike). */
function cardWithTitle(page: Page, title: string) {
  return page.locator('.card').filter({ has: page.getByText(title, { exact: true }) });
}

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

  const topCategories = page
    .locator('section.card')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'Maiores categorias do mês' }) });
  await expect(topCategories.getByRole('row').filter({ hasText: 'Supermercado' })).toContainText(/200,00\s*€/);

  // Nothing is committed for the next 30 days, so the list says so.
  await expect(page.getByRole('heading', { level: 2, name: 'Próximos 30 dias' })).toBeVisible();
  await expect(page.getByText('Nada comprometido nos próximos 30 dias.', { exact: true })).toBeVisible();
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
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toHaveCount(0);
});
