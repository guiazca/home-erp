import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs } from './auth.helper';
import { findCategoryId } from './seed.helper';

// Screen test: Relatório mensal (ReportPage, /relatorio).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'relatorio.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o relatório mensal sem movimentos diz isso e tem o filtro de pessoa', async ({ page }) => {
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

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/monthly') && r.ok()), page.goto('/relatorio')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Relatório mensal' })).toBeVisible();
  await expect(page.getByLabel('Pessoa')).toHaveValue('');
  await expect(page.getByRole('option', { name: 'Todos (consolidado)' })).toHaveCount(1);
  await expect(page.getByText('Sem movimentos neste mês.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar o relatório é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/reports/monthly*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/relatorio');
  await expect(page.getByRole('alert')).toHaveText('Não foi possível carregar o relatório.');
  await expect(page.getByText('Sem movimentos neste mês.', { exact: true })).toHaveCount(0);
});

test('com uma despesa registada, o relatório mostra as categorias e o total', async ({ page }) => {
  await loginAs(page, ACCOUNT);

  // Seed one account and one expense through the API the pages use; the session cookie is shared.
  const account = await page.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(account.ok()).toBeTruthy();
  const accountId = (await account.json()).id as string;

  const groceries = await findCategoryId(page, 'Supermercado');

  const created = await page.request.post('/api/v1/finance/transactions/expense', {
    data: {
      accountId,
      categoryId: groceries,
      amount: '12.50',
      currency: 'EUR',
      date: new Date().toISOString().slice(0, 10),
      description: 'Despesa sintética',
      idempotencyKey: `relatorio-${Date.now()}`,
    },
  });
  expect(created.ok()).toBeTruthy();

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/monthly') && r.ok()), page.goto('/relatorio')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Relatório mensal' })).toBeVisible();
  await expect(page.getByText('Sem movimentos neste mês.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Totais por moeda' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: /Despesas por categoria/ })).toBeVisible();

  // The amount itself: in the total of the currency, and in the chosen category and no other.
  const totals = page.locator('.report-currency').filter({ has: page.getByRole('heading', { level: 3, name: 'EUR', exact: true }) });
  await expect(totals.locator('.stat__value.negative')).toHaveText(/^12,50\s*€$/);
  const categoryRows = totals.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(categoryRows).toHaveCount(1);
  await expect(categoryRows).toContainText('Supermercado');
  await expect(categoryRows.getByRole('cell').last()).toHaveText(/^12,50\s*€$/);
});
