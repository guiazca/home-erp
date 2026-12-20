import { expect, test } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Relatório anual (AnnualReportPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({
  baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}`,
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
  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/reports/annual') && r.ok()), page.goto('/relatorio-anual')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Relatório anual' })).toBeVisible();
  await expect(page.getByLabel('Ano')).toHaveValue(currentYear);
  await expect(page.getByText('Sem movimentos neste ano.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Descarregar CSV do ano' })).toHaveAttribute(
    'href',
    `/api/v1/reports/export/annual?year=${currentYear}`,
  );

  // Changing the year asks the API for that year, and the CSV link follows it.
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/reports/annual?year=2019') && r.ok()),
    page.getByLabel('Ano').fill('2019'),
  ]);
  await expect(page.getByRole('link', { name: 'Descarregar CSV do ano' })).toHaveAttribute(
    'href',
    '/api/v1/reports/export/annual?year=2019',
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

  await page.route('**/api/v1/reports/annual*', (route) =>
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
});
