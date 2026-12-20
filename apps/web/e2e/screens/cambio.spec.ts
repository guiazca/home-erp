import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Câmbio (RatesPage, manual rates used only by the reports).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the source and the values are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'cambio.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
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

test('o utilizador regista uma taxa e vê-a na tabela', async ({ page }) => {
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

  await page.goto('/cambio');
  await expect(page.getByRole('heading', { level: 1, name: 'Taxas de câmbio (relatórios)' })).toBeVisible();
  await expect(page.getByText('Ainda não há taxas registadas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Sem taxa, os valores em BRL ficam por converter nos relatórios.')).toBeVisible();

  await page.getByLabel(/^Taxa \(1 BRL = \? /).fill('0,165');
  await page.getByLabel('Fonte').fill('Fonte sintética');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/exchange-rates') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Registar taxa', exact: true }).click(),
  ]);
  await expect(page.getByRole('cell', { name: 'Fonte sintética', exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há taxas registadas.', { exact: true })).toHaveCount(0);
});

test('uma taxa que não se lê não é enviada e o campo diz porquê', async ({ page }) => {
  await login(page);
  await page.goto('/cambio');
  await page.getByLabel(/^Taxa \(1 BRL = \? /).fill('1.2.3');
  await expect(page.getByText('Não é possível ler esta taxa. Exemplos: 0.165 ou 0,165.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Registar taxa', exact: true })).toBeDisabled();
});

test('uma falha ao carregar as taxas é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/exchange-rates', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/cambio');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há taxas registadas.', { exact: true })).toHaveCount(0);
});
