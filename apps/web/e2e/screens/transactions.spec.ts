import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs } from './auth.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome } from './seed.helper';

// Screen test: Transações (TransactionsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration and is the household owner, so write buttons are shown.
// Synthetic data only. Covers the list, the search and kind filter, the export panel, the expense,
// income and transfer forms (with their save, conflict and network-failure paths), the category change
// with its rule proposal, cancellation and pagination. The installment form is covered by the cards screen.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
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
  if (accountCreated) return loginAs(page, ACCOUNT);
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

test('a pesquisa e o filtro por tipo sem resultados são ditos; o filtro por tipo muda a lista', async ({ page }) => {
  await registerAndLogin(page);
  await page.goto('/transacoes');
  await expect(page.getByText('Sem transações.', { exact: true })).toBeVisible();

  // A income and an expense: the type filter must hide one of them, not just keep the list as it is.
  const account = await createAccount(page, 'Conta de filtro sintética');
  const salary = await findCategoryId(page, 'Salário');
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordIncome(page, { accountId: account, categoryId: salary, amount: '300.00', description: 'Receita de filtro sintética' });
  await recordExpense(page, { accountId: account, categoryId: groceries, amount: '45.00', description: 'Despesa de filtro sintética' });
  await page.goto('/transacoes');
  await expect(page.getByText('Despesa de filtro sintética', { exact: true })).toBeVisible();

  // The search is sent to the API; wait for that answer before checking the message.
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('search=Inexistente') && r.ok()),
    page.getByLabel('Pesquisar').fill('Inexistente sintético'),
  ]);
  await expect(page.getByText('Nenhuma transação corresponde à pesquisa ou ao filtro.', { exact: true })).toBeVisible();
  await expect(page.getByText('Sem transações.', { exact: true })).toHaveCount(0);

  // Clear the search, then filter by type: only the income stays.
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('kind=INCOME') && r.ok()),
    page.getByLabel('Pesquisar').fill(''),
    page.getByLabel('Tipo').selectOption('INCOME'),
  ]);
  await expect(page.getByText('Receita de filtro sintética', { exact: true })).toBeVisible();
  await expect(page.getByText('Despesa de filtro sintética', { exact: true })).toHaveCount(0);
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

  await page.route('**/api/v1/finance/transactions**', (route) =>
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

/** Opens the expense form from the page buttons and waits for it to show. */
async function openExpenseForm(page: Page) {
  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();
}

/** The first expense category of the household that is not the given one. */
async function anotherExpenseCategory(page: Page, notThisId: string): Promise<string> {
  const categories = await page.request.get('/api/v1/finance/categories/flat');
  const found = ((await categories.json()) as { id: string; type: string; parentId: string | null }[]).find(
    (c) => c.type === 'EXPENSE' && c.parentId && c.id !== notThisId,
  );
  expect(found).toBeTruthy();
  return found!.id;
}

test('a despesa registada no formulário aparece na lista com o valor, a conta e a categoria', async ({ page }) => {
  await registerAndLogin(page);
  const accountId = await createAccount(page, 'Conta à vista sintética');
  const groceries = await findCategoryId(page, 'Supermercado');

  await openExpenseForm(page);
  await page.getByLabel('Valor', { exact: true }).fill('12,50');
  await page.getByLabel('Descrição', { exact: true }).fill('Compra sintética no formulário');
  await page.getByLabel('Categoria', { exact: true }).selectOption(groceries);
  await page.getByLabel('Pago com', { exact: true }).selectOption(accountId);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/transactions/expense') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toHaveCount(0);
  const row = page.getByRole('row').filter({ hasText: 'Compra sintética no formulário' });
  await expect(row).toContainText('Conta à vista sintética');
  await expect(row).toContainText(/−\s*12,50\s*€/);
  await expect(row.getByRole('combobox')).toHaveValue(groceries);
});

test('a receita registada no formulário entra na conta escolhida, com sinal positivo', async ({ page }) => {
  await registerAndLogin(page);
  const accountId = await createAccount(page, 'Conta de receitas sintética');
  const salary = await findCategoryId(page, 'Salário');

  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Receita', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova receita', exact: true })).toBeVisible();
  await page.getByLabel('Valor', { exact: true }).fill('1000,00');
  await page.getByLabel('Descrição', { exact: true }).fill('Receita sintética no formulário');
  await page.getByLabel('Categoria', { exact: true }).selectOption(salary);
  await page.getByLabel('Conta', { exact: true }).selectOption(accountId);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/transactions/income') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  await expect(page.getByRole('heading', { level: 2, name: 'Nova receita', exact: true })).toHaveCount(0);
  const row = page.getByRole('row').filter({ hasText: 'Receita sintética no formulário' });
  await expect(row).toContainText('Conta de receitas sintética');
  await expect(row).toContainText(/\+\s*1[\s\u00a0\u202f]000,00\s*€/);
});

test('uma transferência entre contas próprias aparece como transferência, sem ser receita nem despesa', async ({ page }) => {
  await registerAndLogin(page);
  const from = await createAccount(page, 'Conta origem sintética');
  const to = await createAccount(page, 'Conta destino sintética');

  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Transferência', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Transferência entre contas', exact: true })).toBeVisible();
  await expect(page.getByText('Uma transferência entre contas próprias não é receita nem despesa.', { exact: true })).toBeVisible();
  await page.getByLabel('De', { exact: true }).selectOption(from);
  await page.getByLabel('Para', { exact: true }).selectOption(to);
  await page.getByLabel('Valor enviado (EUR)', { exact: true }).fill('100,00');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/transactions/transfer') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  await expect(page.getByRole('heading', { level: 2, name: 'Transferência entre contas', exact: true })).toHaveCount(0);
  const row = page.getByRole('row').filter({ hasText: 'Transferência' }).first();
  await expect(row).toContainText('Conta origem sintética → Conta destino sintética');
  // Named as a transfer both in the type and, without a description of its own, in the description.
  await expect(row.getByRole('cell', { name: 'Transferência', exact: true })).toHaveCount(2);
  // Not income and not expense: the amount has no + or − sign in the transfer row.
  await expect(row).toContainText(/100,00/);
  await expect(row).not.toContainText(/[+−-]\s?100,00/);
});

test('uma resposta 409 ao guardar diz que o resultado é incerto e bloqueia o envio até rever', async ({ page }) => {
  await registerAndLogin(page);
  const accountId = await createAccount(page, 'Conta com conflito sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  await page.route('**/api/v1/finance/transactions/expense', (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Conflito', status: 409, detail: 'Conflito fictício.' }),
    }),
  );

  await openExpenseForm(page);
  await page.getByLabel('Valor', { exact: true }).fill('7,00');
  await page.getByLabel('Descrição', { exact: true }).fill('Despesa sintética em conflito');
  await page.getByLabel('Categoria', { exact: true }).selectOption(groceries);
  await page.getByLabel('Pago com', { exact: true }).selectOption(accountId);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();

  await expect(
    page.getByText('O resultado é incerto. Revise os dados e tente novamente, ou cancele para descartar.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resultado incerto', exact: true })).toBeDisabled();
  // The form stays open with the data: nothing was lost.
  await expect(page.getByLabel('Descrição', { exact: true })).toHaveValue('Despesa sintética em conflito');
  await page.unroute('**/api/v1/finance/transactions/expense');
});

test('uma falha de rede ao guardar mantém o formulário com os dados', async ({ page }) => {
  await registerAndLogin(page);
  const accountId = await createAccount(page, 'Conta sem rede sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  await page.route('**/api/v1/finance/transactions/expense', (route) => route.abort('failed'));

  await openExpenseForm(page);
  await page.getByLabel('Valor', { exact: true }).fill('3,00');
  await page.getByLabel('Descrição', { exact: true }).fill('Despesa sintética sem rede');
  await page.getByLabel('Categoria', { exact: true }).selectOption(groceries);
  await page.getByLabel('Pago com', { exact: true }).selectOption(accountId);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'Erro:' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();
  await expect(page.getByLabel('Descrição', { exact: true })).toHaveValue('Despesa sintética sem rede');
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeEnabled();
  await page.unroute('**/api/v1/finance/transactions/expense');
});

test('trocar a categoria de uma despesa propõe uma regra, que se pode adiar ou criar', async ({ page }) => {
  await registerAndLogin(page);
  const groceries = await findCategoryId(page, 'Supermercado');
  const accountId = await createAccount(page, 'Conta para categoria sintética');
  await recordExpense(page, { accountId, categoryId: groceries, amount: '9.90', description: 'Movimento sintético para recategorizar' });
  const other = await anotherExpenseCategory(page, groceries);

  await page.goto('/transacoes');
  const row = page.getByRole('row').filter({ hasText: 'Movimento sintético para recategorizar' });
  await expect(row).toBeVisible();
  await page.getByLabel('Categoria de Movimento sintético para recategorizar').selectOption(other);

  const proposal = page.getByRole('status').filter({ hasText: 'Criar regra para o futuro?' });
  await expect(proposal.getByRole('heading', { name: 'Criar regra para o futuro?' })).toBeVisible();
  await expect(proposal.getByText('não serão alterados', { exact: false })).toBeVisible();

  // «Agora não» closes the proposal and creates nothing.
  await proposal.getByRole('button', { name: 'Agora não', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Criar regra para o futuro?' })).toHaveCount(0);
  await expect(row.getByRole('combobox')).toHaveValue(other);

  // A second change proposes again; «Criar regra» stores the rule and closes the proposal.
  await page.getByLabel('Categoria de Movimento sintético para recategorizar').selectOption(groceries);
  await expect(page.getByRole('heading', { name: 'Criar regra para o futuro?' })).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/categorization/rules') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar regra', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { name: 'Criar regra para o futuro?' })).toHaveCount(0);
});

// Seeds one account and one expense category id through the API the pages use.
async function seedAccountAndCategory(page: Page) {
  const account = await page.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(account.ok()).toBeTruthy();
  const accountId = (await account.json()).id as string;
  const categories = await page.request.get('/api/v1/finance/categories/flat');
  const expense = (await categories.json()).find((c: { type: string; parentId: string | null }) => c.type === 'EXPENSE' && c.parentId);
  expect(expense).toBeTruthy();
  return { accountId, categoryId: expense.id as string };
}

async function seedExpense(page: Page, ids: { accountId: string; categoryId: string }, description: string, key: string) {
  const created = await page.request.post('/api/v1/finance/transactions/expense', {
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
  await registerAndLogin(page); // creates the account when this test runs alone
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
    page.waitForResponse((r) => /\/api\/v1\/finance\/transactions\/[^/]+$/.test(r.url()) && r.request().method() === 'DELETE' && r.ok()),
    dialog.getByRole('button', { name: 'Anular movimento' }).click(),
  ]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The reversed movement leaves the list.
  await expect(page.getByText('Despesa sintética a anular', { exact: true })).toHaveCount(0);
});

test('a lista pagina quando há mais de cem movimentos', async ({ page }) => {
  await registerAndLogin(page); // creates the account when this test runs alone
  const ids = await seedAccountAndCategory(page);
  // The list asks for 100 rows per page; 101 movements produce a second page.
  for (let i = 0; i < 101; i += 1) {
    await seedExpense(page, ids, `Movimento sintético ${i}`, `paginar-${Date.now()}-${i}`);
  }

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/finance/transactions?') && r.ok()), page.goto('/transacoes')]);
  // The newest 101 are these movements: the first page holds 100 of them, the next page the last one.
  const ours = page.getByRole('row').filter({ hasText: /Movimento sintético \d/ });
  await expect(ours).toHaveCount(100);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('cursor=') && r.ok()),
    page.getByRole('button', { name: 'Próxima página →' }).click(),
  ]);
  await expect(page.getByRole('button', { name: '← Primeira página' })).toBeVisible();
  await expect(ours).toHaveCount(1);

  await page.getByRole('button', { name: '← Primeira página' }).click();
  await expect(page.getByRole('button', { name: '← Primeira página' })).toHaveCount(0);
  await expect(ours).toHaveCount(100);
});

test('uma compra com cartão em moeda estrangeira regista o valor faturado e o valor original à parte', async ({ page }) => {
  await registerAndLogin(page); // creates the account when this test runs alone
  const categories = await page.request.get('/api/v1/finance/categories/flat');
  const expense = ((await categories.json()) as { id: string; type: string; parentId: string | null }[]).find(
    (c) => c.type === 'EXPENSE' && c.parentId,
  );
  expect(expense).toBeTruthy();
  const card = await page.request.post('/api/v1/finance/cards', {
    data: { name: 'Cartão EUR sintético', currency: 'EUR', closingDay: 20, dueDay: 28 },
  });
  expect(card.ok()).toBeTruthy();
  const cardId = ((await card.json()) as { id: string }).id;

  await page.goto('/transacoes');
  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await page.getByLabel('Descrição', { exact: true }).fill('Compra sintética no Brasil');
  await page.getByLabel('Valor', { exact: true }).fill('18,5');
  await page.getByLabel('Categoria', { exact: true }).selectOption(expense!.id);
  await page.getByLabel('Pago com', { exact: true }).selectOption(`card:${cardId}`);
  await page.getByLabel('Valor original', { exact: true }).fill('100,5');
  await page.getByLabel('Moeda original', { exact: true }).fill('BRL');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/transactions/expense') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  // A lista mostra o valor faturado na moeda do cartão; o original não entra nos montantes.
  await expect(page.getByText('Compra sintética no Brasil', { exact: true })).toBeVisible();
  await expect(page.getByText(/18,50\s*€/).first()).toBeVisible();
});

test('corrigir uma despesa: o corrigido entra no lugar do errado, que fica no histórico com o motivo', async ({ page }) => {
  await registerAndLogin(page);
  const accountId = await createAccount(page, 'Conta de correção sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordExpense(page, { accountId, categoryId: groceries, amount: '12.50', description: 'Compra a corrigir' });

  await page.goto('/transacoes');
  const row = page.getByRole('row').filter({ hasText: 'Compra a corrigir' });
  await expect(row).toContainText(/12,50\s*€/);
  await row.getByRole('button', { name: /^Corrigir Compra a corrigir/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Corrigir «Compra a corrigir»' })).toBeVisible();

  await page.getByLabel('Valor (EUR)', { exact: true }).fill('15,00');
  await page.getByLabel('Categoria', { exact: true }).selectOption(await findCategoryId(page, 'Restaurantes'));
  await page.getByLabel('Motivo da correção (pelo menos 3 caracteres)', { exact: true }).fill('Valor lido errado');
  const [correctResponse] = await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/transactions\/[^/]+\/correct$/.test(r.url()) && r.request().method() === 'POST' && r.ok(),
    ),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  // The answer names the original that was cancelled (kept in the history) and the new movement.
  const corrected = (await correctResponse.json()) as { id: string; cancelledId: string; correlationId: string };
  expect(corrected.cancelledId).toMatch(/^[0-9a-f-]{36}$/);
  expect(corrected.id).not.toBe(corrected.cancelledId);
  expect(corrected.correlationId).toBeTruthy();
  await expect(page.getByRole('heading', { level: 2, name: 'Corrigir «Compra a corrigir»' })).toHaveCount(0);

  // The corrected expense takes the place of the wrong one: the list shows the new amount and no longer the old one.
  await expect(page.getByRole('row').filter({ hasText: 'Compra a corrigir' }).filter({ hasText: '15,00' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'Compra a corrigir' }).filter({ hasText: '12,50' })).toHaveCount(0);
});
