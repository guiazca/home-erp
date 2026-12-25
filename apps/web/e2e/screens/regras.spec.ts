import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Regras de categorização (RulesPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the patterns below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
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

test('o utilizador cria, desativa e apaga uma regra', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Regras');
  await expect(page.getByRole('heading', { level: 1, name: 'Regras de categorização' })).toBeVisible();
  await expect(page.getByText('Ainda não há regras.', { exact: true })).toBeVisible();

  await page.getByLabel('Texto').fill('Mercado sintético');
  await page.getByLabel('Categoria').selectOption({ index: 1 });
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/categorization/rules') && r.request().method() === 'POST' && r.ok()),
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
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Regras');
  await page.getByLabel('Texto').fill('ab');
  await page.getByRole('button', { name: 'Criar regra', exact: true }).click();
  const texto = page.getByLabel('Texto');
  await expect(texto).toHaveJSProperty('validity.valid', false);
});

test('quem só pode ler não vê o botão de criar regra', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Regras');
  await expect(page.getByRole('heading', { level: 1, name: 'Regras de categorização' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Criar regra', exact: true })).toHaveCount(0);
});

test('uma falha ao carregar as regras é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/categorization/rules', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Regras');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há regras.', { exact: true })).toHaveCount(0);
});
