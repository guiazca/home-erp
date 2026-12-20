import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Cartões (CardsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'cartoes.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const CARD = 'Cartão sintético';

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

test('o utilizador cria um cartão e vê-o na lista', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta' }).click(),
  ]);

  await page.goto('/cartoes');
  await expect(page.getByRole('heading', { level: 1, name: 'Cartões' })).toBeVisible();
  await expect(page.getByText('Ainda não há cartões.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(CARD);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/cards') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar cartão', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(CARD) })).toBeVisible();
  await expect(page.getByText('Ainda não há cartões.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Dívida total', { exact: true })).toBeVisible();
});

test('uma falha ao carregar os cartões é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/cards', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/cartoes');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há cartões.', { exact: true })).toHaveCount(0);
});
