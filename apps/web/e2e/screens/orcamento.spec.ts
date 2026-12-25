import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { CURRENT_BUDGET_MONTH, createAccount, findCategoryId, recordExpense, setBudgetLimit, TODAY } from './seed.helper';

// Screen test: Orçamentos (BudgetPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names and amounts below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'orcamento.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** The line of one category inside the EUR section; the line shows the path, «Grupo / Categoria». */
function lineOf(page: Page, category: string) {
  return page.locator('.budget-line').filter({ hasText: ' / ' + category });
}

/** The previous month as the month input shows it (YYYY-MM). */
function previousMonth(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}

test('sem limites, o orçamento diz isso; «Novo limite» abre o formulário e «Cancelar» fecha-o', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Orçamento');
  await expect(page.getByRole('heading', { level: 1, name: 'Orçamentos' })).toBeVisible();
  await expect(
    page.getByText('Limite mensal de despesas por categoria e moeda. Conta o que foi efetivamente gasto.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Sem limites nem despesas neste mês.', { exact: true })).toBeVisible();
  await expect(page.getByText('Use «Novo limite» para definir quanto quer gastar por categoria.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo limite', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Novo limite mensal' })).toBeVisible();
  // The keyboard user is in the form (its title), and «Cancelar» gives the focus back to «Novo limite».
  await expect(page.getByRole('heading', { level: 2, name: 'Novo limite mensal' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Novo limite mensal' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Novo limite', exact: true })).toBeFocused();
});

test('o utilizador define um limite pelo formulário e vê-o com o gasto e o disponível', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const accountId = await createAccount(page, 'Conta corrente sintética');
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordExpense(page, { accountId, categoryId: groceries, amount: '120.00', description: 'Compras sintéticas' });

  await goToScreen(page, 'Orçamento');
  // The 120 spent has no limit yet, so the month shows it as spending without a limit.
  await expect(page.getByText('Gasto em categorias sem limite:', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Novo limite', exact: true }).click();

  await page.getByLabel('Categoria de despesa', { exact: true }).selectOption(groceries);
  await page.getByLabel('Limite', { exact: true }).fill('300,00');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/budgets/limits') && r.request().method() === 'PUT' && r.ok()),
    page.getByRole('button', { name: 'Guardar limite', exact: true }).click(),
  ]);

  await expect(page.getByRole('heading', { level: 2, name: 'Novo limite mensal' })).toHaveCount(0);
  const line = lineOf(page, 'Supermercado');
  await expect(line).toContainText('Dentro do limite');
  await expect(line).toContainText(/120,00\s*€\s*de\s*300,00\s*€/);
  await expect(line).toContainText(/disponível\s+180,00\s*€/);
  await expect(line).toContainText('40,0%');
  await expect(line.getByRole('img', { name: '40,0% usado' })).toBeVisible();
  // The month total shows the spend that has no limit: nothing here.
  await expect(page.getByText('Gasto em categorias sem limite:', { exact: false })).toHaveCount(0);
});

test('os três estados do limite aparecem com rótulo: dentro, perto e excedido', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const accountId = await createAccount(page, 'Conta de limites sintética');
  const restaurants = await findCategoryId(page, 'Restaurantes');
  const coffee = await findCategoryId(page, 'Café');
  const groceries = await findCategoryId(page, 'Supermercado');

  await setBudgetLimit(page, restaurants, '100.00');
  await recordExpense(page, { accountId, categoryId: restaurants, amount: '85.00', description: 'Jantar sintético' });
  await setBudgetLimit(page, coffee, '20.00');
  await recordExpense(page, { accountId, categoryId: coffee, amount: '26.00', description: 'Café sintético' });
  await setBudgetLimit(page, groceries, '300.00');

  await goToScreen(page, 'Orçamento');
  await expect(lineOf(page, 'Restaurantes')).toContainText('Perto do limite (80%)');
  await expect(lineOf(page, 'Café')).toContainText('Excedido');
  await expect(lineOf(page, 'Café')).toContainText(/[-−]6,00\s*€/);
  await expect(lineOf(page, 'Supermercado')).toContainText('Dentro do limite');
});

test('o utilizador altera um limite e depois elimina-o, com confirmação', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Orçamento');
  const line = lineOf(page, 'Café');
  await expect(line).toBeVisible();

  await line.getByRole('button', { name: 'Editar limite', exact: true }).click();
  // The edit form takes the focus: the keyboard user types the new limit without a click.
  await expect(page.getByLabel('Novo limite (EUR)')).toBeFocused();
  await page.getByLabel('Novo limite (EUR)').fill('200,00');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/budgets/limits') && r.request().method() === 'PUT' && r.ok()),
    line.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(line).toContainText(/de\s+200,00\s*€/);
  await expect(line).toContainText('Dentro do limite');
  // Leaving the form returns the focus to the line's «Editar limite».
  await expect(line.getByRole('button', { name: 'Editar limite', exact: true })).toBeFocused();

  await line.getByRole('button', { name: 'Eliminar limite', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Eliminar o limite de ".*Café" \(EUR\)\?/ });
  await expect(dialog).toContainText('As despesas registadas não são alteradas');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/budgets/limits') && r.request().method() === 'DELETE' && r.ok()),
    dialog.getByRole('button', { name: 'Eliminar', exact: true }).click(),
  ]);
  await expect(lineOf(page, 'Café')).toHaveCount(0);
  // The spend stays in the month; only the limit goes.
  await expect(page.getByText('Gasto em categorias sem limite:', { exact: false })).toBeVisible();
});

test('mudar de mês pede ao servidor esse mês e «Mês atual» volta ao presente', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Orçamento');
  await expect(page.getByLabel('Escolher mês')).toHaveValue(TODAY.slice(0, 7));

  const month = previousMonth();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/api/v1/finance/budgets/status?month=${month}-15`) && r.ok()),
    page.getByRole('button', { name: 'Mês anterior', exact: true }).click(),
  ]);
  await expect(page.getByLabel('Escolher mês')).toHaveValue(month);
  await expect(page.getByText('Sem limites nem despesas neste mês.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Mês atual', exact: true }).click();
  await expect(page.getByLabel('Escolher mês')).toHaveValue(CURRENT_BUDGET_MONTH.slice(0, 7));
  await expect(page.getByRole('button', { name: 'Mês atual', exact: true })).toHaveCount(0);
});

test('quem só pode ler não vê «Novo limite», «Editar limite» nem «Eliminar limite»', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  await page.goto('/');
  await goToScreen(page, 'Orçamento');
  await expect(lineOf(page, 'Supermercado')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo limite', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar limite', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Eliminar limite', exact: true })).toHaveCount(0);
});

test('uma falha ao carregar o orçamento é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/budgets/status*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/orcamento');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Sem limites nem despesas neste mês.', { exact: true })).toHaveCount(0);
});

// Regression (QA 1.2, D1): a movement recorded on the transactions screen must show in the
// budget at once, when the person goes there inside the app (no reload).
test('lançar uma despesa na página de transações atualiza o orçamento sem recarregar', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Orçamento');
  const before = lineOf(page, 'Supermercado');
  await expect(before).toContainText(/120,00\s*€\s*de\s*300,00\s*€/);

  await goToScreen(page, 'Transações');
  await page.getByRole('button', { name: 'Despesa', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova despesa', exact: true })).toBeVisible();
  await page.getByLabel('Valor', { exact: true }).fill('10,00');
  await page.getByLabel('Descrição', { exact: true }).fill('Despesa sintética de teste');
  await page.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Alimentação / Supermercado' });
  await page.getByLabel('Pago com', { exact: true }).selectOption({ label: 'Conta corrente sintética' });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/transactions/expense') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  // In-app navigation only: a reload would hide the stale cache this test is about.
  await goToScreen(page, 'Orçamento');
  await expect(lineOf(page, 'Supermercado')).toContainText(/130,00\s*€\s*de\s*300,00\s*€/);
});
