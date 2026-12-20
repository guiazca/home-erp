import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Regras de categorização (RulesPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the patterns below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'regras.teste@example.com',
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

test('o utilizador cria, desativa e apaga uma regra', async ({ page }) => {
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

  await page.goto('/regras');
  await expect(page.getByRole('heading', { level: 1, name: 'Regras de categorização' })).toBeVisible();
  await expect(page.getByText('Ainda não há regras.', { exact: true })).toBeVisible();

  await page.getByLabel('Texto').fill('Mercado sintético');
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/categorization/rules') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar regra', exact: true }).click(),
  ]);
  await expect(page.getByRole('cell', { name: 'contém «Mercado sintético»', exact: true })).toBeVisible();
  await expect(page.getByText('Ativa', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Desativar', exact: true }).click();
  await expect(page.getByText('Desativada', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Apagar a regra «Mercado sintético»' }).click();
  await expect(page.getByRole('dialog', { name: 'Apagar a regra «Mercado sintético»?' })).toBeVisible();
  await page.getByRole('button', { name: 'Apagar regra', exact: true }).click();
  await expect(page.getByText('Ainda não há regras.', { exact: true })).toBeVisible();
});

test('uma regra com menos de três caracteres não é aceite pelo formulário', async ({ page }) => {
  await login(page);
  await page.goto('/regras');
  await page.getByLabel('Texto').fill('ab');
  await page.getByRole('button', { name: 'Criar regra', exact: true }).click();
  const texto = page.getByLabel('Texto');
  await expect(texto).toHaveJSProperty('validity.valid', false);
});

test('uma falha ao carregar as regras é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/categorization/rules', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/regras');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há regras.', { exact: true })).toHaveCount(0);
});
