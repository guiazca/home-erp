import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs } from './auth.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome } from './seed.helper';

// Screen test: Conciliação (TransferPairingPage, /conciliacao).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'conciliacao.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('sem transferências por emparelhar, a Conciliação diz isso', async ({ page }) => {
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

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/transfers/candidates') && r.ok()), page.goto('/conciliacao')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Emparelhar transferências' })).toBeVisible();
  await expect(page.getByText(/^Período analisado:/)).toBeVisible();
  await expect(page.getByText('Não há transferências por emparelhar neste período.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar os candidatos é dita, não mostra um ecrã vazio', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);

  await page.route('**/api/v1/transfers/candidates*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/conciliacao');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Não há transferências por emparelhar neste período.', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/transfers/candidates*');
});

test('um débito e um crédito iguais em contas diferentes aparecem como par; cancelar não liga nada', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const from = await createAccount(page, 'Conta de saída sintética');
  const to = await createAccount(page, 'Conta de entrada sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  const salary = await findCategoryId(page, 'Salário');
  await recordExpense(page, { accountId: from, categoryId: groceries, amount: '80.00', description: 'Saída sintética para par' });
  await recordIncome(page, { accountId: to, categoryId: salary, amount: '80.00', description: 'Entrada sintética para par' });

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/transfers/candidates') && r.ok()), page.goto('/conciliacao')]);
  const pair = page.locator('.card').filter({ hasText: 'Saída sintética para par' });
  await expect(pair).toContainText('Entrada sintética para par');
  await expect(pair).toContainText('Conta de saída sintética');
  await expect(pair).toContainText('Conta de entrada sintética');
  // Each side shows its amount once: the outflow and the inflow.
  await expect(pair.getByText(/80,00\s*€/)).toHaveCount(2);

  // Nothing is sent before the explicit confirmation: the warning shows first, with the consequences.
  await pair.getByRole('button', { name: 'Confirmar: é uma transferência', exact: true }).click();
  await expect(page.getByText(/^Ao emparelhar, as duas transações originais ficam canceladas/)).toBeVisible();
  await expect(page.getByText(/^Não há desemparelhamento na aplicação/)).toBeVisible();

  await pair.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByText(/^Ao emparelhar, as duas transações originais ficam canceladas/)).toHaveCount(0);
  await expect(pair.getByRole('button', { name: 'Confirmar: é uma transferência', exact: true })).toBeVisible();
});

test('emparelhar liga os dois movimentos numa transferência e a lista de candidatos fica vazia', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.goto('/conciliacao');
  const pair = page.locator('.card').filter({ hasText: 'Saída sintética para par' });
  await expect(pair).toBeVisible();

  await pair.getByRole('button', { name: 'Confirmar: é uma transferência', exact: true }).click();
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/transfers/pair') && r.request().method() === 'POST' && r.ok()),
    pair.getByRole('button', { name: 'Emparelhar', exact: true }).click(),
  ]);
  await expect(page.getByText('Não há transferências por emparelhar neste período.', { exact: true })).toBeVisible();
  await expect(page.getByText('Saída sintética para par')).toHaveCount(0);
});

test('uma falha ao emparelhar é dita junto à página e não desfaz a lista', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const from = await createAccount(page, 'Conta de saída com erro sintética');
  const to = await createAccount(page, 'Conta de entrada com erro sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  const salary = await findCategoryId(page, 'Salário');
  await recordExpense(page, { accountId: from, categoryId: groceries, amount: '15.00', description: 'Saída com erro para par' });
  await recordIncome(page, { accountId: to, categoryId: salary, amount: '15.00', description: 'Entrada com erro para par' });
  await page.route('**/api/v1/transfers/pair', (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Não emparelhável', status: 422, detail: 'Falha fictícia ao emparelhar.' }),
    }),
  );

  await page.goto('/conciliacao');
  const pair = page.locator('.card').filter({ hasText: 'Saída com erro para par' });
  await pair.getByRole('button', { name: 'Confirmar: é uma transferência', exact: true }).click();
  await pair.getByRole('button', { name: 'Emparelhar', exact: true }).click();
  await expect(page.getByText('Falha fictícia ao emparelhar.', { exact: true })).toBeVisible();
  await expect(pair).toContainText('Entrada com erro para par');
  await page.unroute('**/api/v1/transfers/pair');
});
