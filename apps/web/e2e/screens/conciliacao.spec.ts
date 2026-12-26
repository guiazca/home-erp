import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs } from './auth.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome } from './seed.helper';

// Screen test: Conciliação (TransferPairingPage, /conciliacao).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
// Order dependency (documented): Later tests use the pairs and the empty-list state of earlier ones: run the whole file, not one test with --grep.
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

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/transfers/candidates') && r.ok()),
    page.goto('/conciliacao'),
  ]);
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

  await page.route('**/api/v1/finance/transfers/candidates*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/conciliacao');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Não há transferências por emparelhar neste período.', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/finance/transfers/candidates*');
});

test('um débito e um crédito iguais em contas diferentes aparecem como par; cancelar não liga nada', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const from = await createAccount(page, 'Conta de saída sintética');
  const to = await createAccount(page, 'Conta de entrada sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  const salary = await findCategoryId(page, 'Salário');
  await recordExpense(page, { accountId: from, categoryId: groceries, amount: '80.00', description: 'Saída sintética para par' });
  await recordIncome(page, { accountId: to, categoryId: salary, amount: '80.00', description: 'Entrada sintética para par' });

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/transfers/candidates') && r.ok()),
    page.goto('/conciliacao'),
  ]);
  const pair = page.locator('.card').filter({ hasText: 'Saída sintética para par' });
  await expect(pair).toContainText('Entrada sintética para par');
  await expect(pair).toContainText('Conta de saída sintética');
  await expect(pair).toContainText('Conta de entrada sintética');
  // Each side shows its amount once: the outflow and the inflow.
  await expect(pair.getByText(/80,00\s*€/)).toHaveCount(2);

  // Nothing is sent before the explicit confirmation: the warning shows first, with the consequences.
  await pair.getByRole('button', { name: 'Confirmar: é uma transferência', exact: true }).click();
  await expect(page.getByText(/^Ao emparelhar, as duas transações originais ficam canceladas/)).toBeVisible();
  await expect(page.getByText(/^Se confirmar por engano, pode desfazer o emparelhamento/)).toBeVisible();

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
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/transfers/pair') && r.request().method() === 'POST' && r.ok()),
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
  await page.route('**/api/v1/finance/transfers/pair', (route) =>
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
  await page.unroute('**/api/v1/finance/transfers/pair');
});

test('um par em moedas diferentes, na taxa registada para o dia, é proposto e emparelha-se', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const today = new Date().toISOString().slice(0, 10);
  // Reference rate for the day: 1 EUR = 2,00 USD. The pair below implies exactly that rate, so it is proposed.
  const rate = await page.request.post('/api/v1/finance/exchange-rates', {
    data: { fromCurrency: 'EUR', toCurrency: 'USD', rate: '2.00', referenceDate: today, source: 'Fonte sintética de câmbio' },
  });
  expect(rate.ok(), await rate.text()).toBeTruthy();

  const from = await createAccount(page, 'Conta de saída em euros sintética');
  const usd = await page.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta de entrada em dólares sintética', kind: 'ASSET', type: 'CHECKING', currency: 'USD' },
  });
  expect(usd.ok()).toBeTruthy();
  const to = ((await usd.json()) as { id: string }).id;
  const groceries = await findCategoryId(page, 'Supermercado');
  const salary = await findCategoryId(page, 'Salário');
  await recordExpense(page, { accountId: from, categoryId: groceries, amount: '100.00', description: 'Saída em câmbio sintética' });
  const income = await page.request.post('/api/v1/finance/transactions/income', {
    data: {
      idempotencyKey: crypto.randomUUID(),
      accountId: to,
      categoryId: salary,
      amount: '200.00',
      currency: 'USD',
      date: today,
      description: 'Entrada em câmbio sintética',
    },
  });
  expect(income.ok(), await income.text()).toBeTruthy();

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/transfers/candidates') && r.ok()),
    page.goto('/conciliacao'),
  ]);
  const pair = page.locator('.card').filter({ hasText: 'Saída em câmbio sintética' });
  await expect(pair).toContainText('Entrada em câmbio sintética');
  await pair.getByRole('button', { name: 'Confirmar: é uma transferência', exact: true }).click();
  const [pairResponse] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/transfers/pair') && r.request().method() === 'POST' && r.ok()),
    pair.getByRole('button', { name: 'Emparelhar', exact: true }).click(),
  ]);
  // The server created one transfer: its id comes back in the answer.
  expect(((await pairResponse.json()) as { transferId?: string }).transferId).toMatch(/^[0-9a-f-]{36}$/);
  // Other pairs of earlier tests may remain in the list; this one must leave it.
  await expect(page.getByText('Saída em câmbio sintética')).toHaveCount(0);

  // Both legs are now one transfer in the transactions list: the debit at 100,00 and the credit.
  await page.goto('/transacoes');
  await expect(page.getByRole('row').filter({ hasText: 'Saída em câmbio sintética' }).filter({ hasText: 'Transferência' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'Entrada em câmbio sintética' }).filter({ hasText: 'Transferência' })).toHaveCount(
    1,
  );
  await expect(page.getByRole('row').filter({ hasText: 'Saída em câmbio sintética' })).toContainText(/100,00/);
  await expect(page.getByRole('row').filter({ hasText: 'Entrada em câmbio sintética' })).toContainText(/200,00/);
});
