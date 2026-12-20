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

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

async function registerAndLogin(page: Page) {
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
