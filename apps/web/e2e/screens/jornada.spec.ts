import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount, signOut } from './auth.helper';
import { categoryIdByName, createAccountOnScreen, recordExpenseOnScreen, recordIncomeOnScreen } from './flows.helper';
import { findCategoryId } from './seed.helper';

// Journey test: one serial path from an empty development database to the data kept after a new sign-in.
// Registration, account, expense and income through the screens, the dashboard, sign-out, sign-in again,
// and the same rows found afterwards. Synthetic data only. The screen specs keep the detailed
// assertions; this one proves that the steps connect and that the data survives a new session.

const APP_URL = process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}`;
test.use({ baseURL: APP_URL });
test.describe.configure({ mode: 'serial' });

const JORNADA = {
  name: 'Utilizador da jornada',
  household: 'Agregado da jornada sintético',
  email: 'jornada.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const OUTRO_AGREGADO = {
  name: 'Outro utilizador sintético',
  household: 'Outro agregado sintético',
  email: 'outro.agregado.teste@example.com',
  password: 'palavra-passe-dummy-456',
};

const ACCOUNT_NAME = 'Conta da jornada';
const EXPENSE = { description: 'Compra da jornada sintética', amount: '12,50' };
const INCOME = { description: 'Receita da jornada sintética', amount: '1000,00' };

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('regista a casa, cria conta, despesa e receita, vê o painel, sai, volta a entrar e encontra tudo', async ({ page, browser }) => {
  // 1. Registration starts a session in the new household.
  await registerAccount(page, JORNADA);

  // 2. The account is created on the accounts screen.
  const accountId = await createAccountOnScreen(page, ACCOUNT_NAME, 'Banco sintético');

  // 3. An expense and an income on that account, each shown in the list with its amount and account.
  const groceries = await findCategoryId(page, 'Supermercado');
  const salary = await categoryIdByName(page, 'Salário');
  const expenseRow = await recordExpenseOnScreen(page, { ...EXPENSE, categoryId: groceries, accountId });
  await expect(expenseRow).toContainText(ACCOUNT_NAME);
  await expect(expenseRow).toContainText(/−\s*12,50\s*€/);
  const incomeRow = await recordIncomeOnScreen(page, { ...INCOME, categoryId: salary, accountId });
  await expect(incomeRow).toContainText(ACCOUNT_NAME);
  await expect(incomeRow).toContainText(/\+\s*1[\s\u00a0\u202f]000,00\s*€/);

  // 4. The dashboard reflects the account.
  await page.goto('/financeiro');
  // The balance of the only account: 1000,00 − 12,50.
  const balance = page.locator('.card').filter({ has: page.getByText('Saldo total', { exact: true }) });
  await expect(balance.locator('.stat__value')).toHaveText(/^987,50\s*€$/);

  // 5. Sign out, then sign in again with the same credentials.
  await signOut(page);
  await loginAs(page, JORNADA);

  // 6. Everything is still there after the new session: both rows, with their amounts and account.
  await page.goto('/transacoes');
  await expect(page.getByRole('row').filter({ hasText: EXPENSE.description })).toContainText(ACCOUNT_NAME);
  await expect(page.getByRole('row').filter({ hasText: EXPENSE.description })).toContainText(/−\s*12,50\s*€/);
  await expect(page.getByRole('row').filter({ hasText: INCOME.description })).toContainText(/\+\s*1[\s\u00a0\u202f]000,00\s*€/);

  // 7. Another household, in its own browser context, does not see these movements.
  const stranger = await browser.newContext({ baseURL: APP_URL });
  try {
    const strangerPage = await stranger.newPage();
    await registerAccount(strangerPage, OUTRO_AGREGADO);
    await strangerPage.goto('/transacoes');
    await expect(strangerPage.getByText('Sem transações.', { exact: true })).toBeVisible();
    await expect(strangerPage.getByRole('row').filter({ hasText: EXPENSE.description })).toHaveCount(0);
    await expect(strangerPage.getByRole('row').filter({ hasText: INCOME.description })).toHaveCount(0);
  } finally {
    await stranger.close();
  }
});
