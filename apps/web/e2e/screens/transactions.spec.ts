import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Transações (TransactionsPage), list section only.
// Starts from an empty development database. The first user is created through
// the app's own registration and is the household owner, so write buttons are shown.
// Synthetic data only. Forms, cancellation and pagination are not covered here.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'transacoes.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

let accountCreated = false;

test.beforeAll(() => {
  resetDevelopmentDatabase();
  accountCreated = false;
});

async function registerAndLogin(page: Page) {
  // The account is created once per file: registering the same email again gets 409.
  if (accountCreated) return login(page);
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
  accountCreated = true;
}

test('o utilizador vê a lista vazia e os botões de registo', async ({ page }) => {
  await registerAndLogin(page);

  await page.goto('/transacoes');
  await expect(page.getByRole('heading', { level: 1, name: 'Transações' })).toBeVisible();
  for (const name of ['Despesa', 'Receita', 'Transferência', 'Parcelado', 'Exportar CSV']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }

  await expect(page.getByText('Sem transações.', { exact: true })).toBeVisible();
  await expect(page.getByText('Registe a primeira com os botões acima.', { exact: true })).toBeVisible();
});

test('a pesquisa e o filtro por tipo sem resultados são ditos', async ({ page }) => {
  await registerAndLogin(page);
  await page.goto('/transacoes');
  await expect(page.getByText('Sem transações.', { exact: true })).toBeVisible();

  // The search is sent to the API; wait for that answer before checking the message.
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('search=Inexistente') && r.ok()),
    page.getByLabel('Pesquisar').fill('Inexistente sintético'),
  ]);
  await expect(page.getByText('Nenhuma transação corresponde à pesquisa ou ao filtro.', { exact: true })).toBeVisible();
  await expect(page.getByText('Sem transações.', { exact: true })).toHaveCount(0);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('kind=INCOME') && r.ok()),
    page.getByLabel('Tipo').selectOption('INCOME'),
  ]);
  await expect(page.getByText('Nenhuma transação corresponde à pesquisa ou ao filtro.', { exact: true })).toBeVisible();
});

test('o painel de exportação abre e fecha', async ({ page }) => {
  await registerAndLogin(page);
  await page.goto('/transacoes');

  const exportButton = page.getByRole('button', { name: 'Exportar CSV', exact: true });
  await expect(exportButton).toHaveAttribute('aria-expanded', 'false');
  await exportButton.click();
  await expect(exportButton).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('heading', { level: 2, name: 'Exportar CSV' })).toBeVisible();

  await exportButton.click();
  await expect(exportButton).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', { level: 2, name: 'Exportar CSV' })).toHaveCount(0);
});

test('uma falha ao carregar a lista é dita, não mostra «sem transações»', async ({ page }) => {
  await registerAndLogin(page);

  await page.route('**/api/v1/transactions**', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/transacoes');
  await expect(page.getByRole('alert').filter({ hasText: 'Falha fictícia do servidor.' })).toBeVisible();
  await expect(page.getByText('Sem transações.', { exact: true })).toHaveCount(0);
});

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
}

// Seeds one account and one expense category id through the API the pages use.
async function seedAccountAndCategory(page: Page) {
  const account = await page.request.post('/api/v1/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(account.ok()).toBeTruthy();
  const accountId = (await account.json()).id as string;
  const categories = await page.request.get('/api/v1/categories/flat');
  const expense = (await categories.json()).find(
    (c: { type: string; parentId: string | null }) => c.type === 'EXPENSE' && c.parentId,
  );
  expect(expense).toBeTruthy();
  return { accountId, categoryId: expense.id as string };
}

async function seedExpense(page: Page, ids: { accountId: string; categoryId: string }, description: string, key: string) {
  const created = await page.request.post('/api/v1/transactions/expense', {
    data: {
      accountId: ids.accountId,
      categoryId: ids.categoryId,
      amount: '12.50',
      currency: 'EUR',
      date: new Date().toISOString().slice(0, 10),
      description,
      idempotencyKey: key,
    },
  });
  expect(created.ok()).toBeTruthy();
}

test('o utilizador anula um movimento com motivo', async ({ page }) => {
  await login(page);
  const ids = await seedAccountAndCategory(page);
  await seedExpense(page, ids, 'Despesa sintética a anular', `anular-${Date.now()}`);

  await page.goto('/transacoes');
  await expect(page.getByText('Despesa sintética a anular', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Anular Despesa sintética a anular/ }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: /Anular «Despesa sintética a anular»/ })).toBeVisible();
  await expect(dialog.getByText('Deixa de contar nos saldos, faturas e relatórios.')).toBeVisible();
  await dialog.getByLabel('Motivo (pelo menos 3 caracteres)').fill('Engano sintético');

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/transactions/') && r.request().method() === 'DELETE' && r.ok()),
    dialog.getByRole('button', { name: 'Anular movimento' }).click(),
  ]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a lista pagina quando há mais de cem movimentos', async ({ page }) => {
  await login(page);
  const ids = await seedAccountAndCategory(page);
  // The list asks for 100 rows per page; 101 movements produce a second page.
  for (let i = 0; i < 101; i += 1) {
    await seedExpense(page, ids, `Movimento sintético ${i}`, `paginar-${Date.now()}-${i}`);
  }

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/transactions?') && r.ok()),
    page.goto('/transacoes'),
  ]);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('cursor=') && r.ok()),
    page.getByRole('button', { name: 'Próxima página →' }).click(),
  ]);
  await expect(page.getByRole('button', { name: '← Primeira página' })).toBeVisible();

  await page.getByRole('button', { name: '← Primeira página' }).click();
  await expect(page.getByRole('button', { name: '← Primeira página' })).toHaveCount(0);
});
