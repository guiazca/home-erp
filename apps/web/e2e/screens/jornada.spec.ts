import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { findCategoryId } from './seed.helper';

// Journey test: one flow from an empty development database to the data kept after a new login.
// Registers the household, creates an account and an expense through the screens, checks the
// dashboard, signs out, signs in again and finds the same data. Synthetic data only.
// Screen-level detail belongs to the screen specs; this one only proves that the steps connect.

const APP_URL = process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}`;
test.use({ baseURL: APP_URL });
test.describe.configure({ mode: 'serial' });

const JORNADA = {
  name: 'Utilizador da jornada',
  household: 'Agregado da jornada sintético',
  email: 'jornada.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const ACCOUNT_NAME = 'Conta da jornada';
const EXPENSE_DESCRIPTION = 'Compra da jornada sintética';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('regista a casa, cria conta e despesa, vê o saldo, sai, volta a entrar e encontra os dados', async ({ page }) => {
  // 1. Registration starts a session.
  await registerAccount(page, JORNADA);

  // 2. Create the account through the accounts screen.
  await page.goto('/contas');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(ACCOUNT_NAME);
  await page.getByLabel('Instituição', { exact: true }).fill('Banco sintético');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/accounts') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Ativos' })).toBeVisible();

  // 3. Register an expense on that account through the transactions screen.
  const accounts = (await (await page.request.get('/api/v1/finance/accounts')).json()) as { id: string; name: string }[];
  const accountId = accounts.find((a) => a.name === ACCOUNT_NAME)?.id;
  expect(accountId).toBeTruthy();
  const groceries = await findCategoryId(page, 'Supermercado');

  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();
  await page.getByLabel('Valor', { exact: true }).fill('12,50');
  await page.getByLabel('Descrição', { exact: true }).fill(EXPENSE_DESCRIPTION);
  await page.getByLabel('Categoria', { exact: true }).selectOption(groceries);
  await page.getByLabel('Pago com', { exact: true }).selectOption(accountId!);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/transactions/expense') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  const row = page.getByRole('row').filter({ hasText: EXPENSE_DESCRIPTION });
  await expect(row).toContainText(ACCOUNT_NAME);
  await expect(row).toContainText(/−\s*12,50\s*€/);

  // 4. The dashboard reflects the account.
  await page.goto('/');
  await expect(page.getByText('Saldo total', { exact: true })).toBeVisible();

  // 5. Sign out, then sign in again with the same credentials.
  await page.getByRole('button', { name: 'Terminar sessão', exact: true }).click();
  await expect(page.getByText('Entrar na sua casa', { exact: true })).toBeVisible();
  await loginAs(page, JORNADA);

  // 6. The data is still there after the new session.
  await page.goto('/transacoes');
  await expect(page.getByRole('row').filter({ hasText: EXPENSE_DESCRIPTION })).toContainText(ACCOUNT_NAME);
});
