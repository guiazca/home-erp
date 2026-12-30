import { readFile } from 'node:fs/promises';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs } from './auth.helper';
import { createAccount, findCategoryId, recordExpense, recordIncome } from './seed.helper';

// Screen test: Relatório anual (AnnualReportPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({
  baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}`,
});
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'relatorio-anual.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o relatório mostra o ano atual vazio e muda de ano', async ({ page }) => {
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

  const currentYear = String(new Date().getFullYear());
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/annual') && r.ok()),
    page.goto('/relatorio-anual'),
  ]);
  await expect(page.getByRole('heading', { level: 1, name: 'Relatório anual' })).toBeVisible();
  await expect(page.getByLabel('Ano')).toHaveValue(currentYear);
  await expect(page.getByText('Sem movimentos neste ano.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Descarregar CSV do ano' })).toHaveAttribute(
    'href',
    `/api/v1/finance/reports/export/annual?year=${currentYear}`,
  );

  // Changing the year asks the API for that year, and the CSV link follows it.
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/annual?year=2019') && r.ok()),
    page.getByLabel('Ano').fill('2019'),
  ]);
  await expect(page.getByRole('link', { name: 'Descarregar CSV do ano' })).toHaveAttribute(
    'href',
    '/api/v1/finance/reports/export/annual?year=2019',
  );
  await expect(page.getByText('Sem movimentos neste ano.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar é dita, não mostra um ecrã vazio', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);

  await page.route('**/api/v1/finance/reports/annual*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({
        title: 'Erro',
        status: 500,
        detail: 'Falha fictícia do servidor.',
      }),
    }),
  );
  await page.goto('/relatorio-anual');
  await expect(page.getByRole('alert')).toHaveText('Não foi possível carregar o relatório.');
  await expect(page.getByText('Sem movimentos neste ano.', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/finance/reports/annual*');
});

test('com movimentos no ano, mostra os totais da moeda, doze meses e o resumo na moeda base', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const accountId = await createAccount(page, 'Conta do relatório anual sintética');
  const salary = await findCategoryId(page, 'Salário');
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordIncome(page, { accountId, categoryId: salary, amount: '500.00', description: 'Receita sintética anual' });
  await recordExpense(page, { accountId, categoryId: groceries, amount: '120.00', description: 'Despesa sintética anual' });

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/annual') && r.ok()),
    page.goto('/relatorio-anual'),
  ]);
  const eur = page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: 'EUR', exact: true }) });
  await expect(eur.locator('.stat__value').first()).toContainText(/500,00\s*€/);
  // One row per month of the year, plus the header.
  await expect(eur.locator('tbody tr')).toHaveCount(12);

  const base = page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: /^Resumo na moeda base/ }) });
  await expect(base.locator('.stat__value').first()).toContainText(/500,00\s*€/);
  await expect(base.locator('.stat__value').nth(3)).toContainText(/120,00\s*€/);
});

test('um ano fora de 2000 a 2100 não pede o relatório; o CSV descarrega o ano escolhido', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.goto('/relatorio-anual');
  const year = page.getByLabel('Ano');
  const csv = page.getByRole('link', { name: 'Descarregar CSV do ano' });
  await expect(year).toBeVisible();

  const requested: string[] = [];
  await page.route('**/api/v1/finance/reports/annual*', (route) => {
    requested.push(route.request().url());
    return route.continue();
  });
  await year.fill('1999');
  await year.fill('');
  await year.fill('20');
  await expect(csv).toHaveAttribute('href', `/api/v1/finance/reports/export/annual?year=${new Date().getFullYear()}`);
  expect(requested).toHaveLength(0);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/annual?year=2020') && r.ok()),
    year.fill('2020'),
  ]);
  await expect(csv).toHaveAttribute('href', '/api/v1/finance/reports/export/annual?year=2020');
  // The file name is fixed (annual-report.csv), so the year is checked in the address and in the content.
  // A download is not announced as a page request, so the address is read from the download itself.
  const download = page.waitForEvent('download');
  await csv.click();
  const file = await download;
  expect(file.url()).toContain('/api/v1/finance/reports/export/annual?year=2020');
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  const content = await readFile(await file.path(), 'utf8');
  expect(content).toContain('2020');
  await page.unroute('**/api/v1/finance/reports/annual*');
});

test('o filtro de conta muda os totais do ano e envia a conta à API', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // Amounts unique to this test, so the year total of the other tests does not interfere.
  const accountA = await createAccount(page, 'Conta A do relatório anual sintética');
  const accountB = await createAccount(page, 'Conta B do relatório anual sintética');
  const salary = await findCategoryId(page, 'Salário');
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordIncome(page, { accountId: accountA, categoryId: salary, amount: '210.00', description: 'Receita A sintética' });
  await recordExpense(page, { accountId: accountA, categoryId: groceries, amount: '45.00', description: 'Despesa A sintética' });
  await recordIncome(page, { accountId: accountB, categoryId: salary, amount: '330.00', description: 'Receita B sintética' });

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/reports/annual') && r.ok()),
    page.goto('/relatorio-anual'),
  ]);
  const eur = page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: 'EUR', exact: true }) });
  const account = page.getByLabel('Conta ou cartão');

  await Promise.all([
    page.waitForResponse((r) => r.url().includes(`accountId=${accountA}`) && r.ok()),
    account.selectOption({ label: 'Conta A do relatório anual sintética' }),
  ]);
  await expect(eur.locator('.stat__value').first()).toContainText(/210,00\s*€/);
  await expect(eur.locator('.stat__value').nth(3)).toContainText(/45,00\s*€/);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes(`accountId=${accountB}`) && r.ok()),
    account.selectOption({ label: 'Conta B do relatório anual sintética' }),
  ]);
  await expect(eur.locator('.stat__value').first()).toContainText(/330,00\s*€/);
  await expect(eur.locator('.stat__value').nth(3)).toContainText(/0,00\s*€/);
  await expect(page.getByRole('link', { name: 'Descarregar CSV do ano' })).toHaveAttribute('href', new RegExp(`accountId=${accountB}`));
});
