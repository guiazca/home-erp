import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Configurações → Utilizadores (UsersSettingsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration and becomes the instance administrator. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'configuracoes.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o administrador fecha e reabre o registo', async ({ page }) => {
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

  await page.goto('/configuracoes/utilizadores');
  await expect(page.locator('.page-header h1')).toHaveText('Configurações › Utilizadores');
  await expect(page.getByRole('heading', { name: 'Registo de novos utilizadores' })).toBeVisible();
  // The schema default keeps registration open (instance_settings.registrationOpen = true).
  await expect(page.getByText('Aberto', { exact: true })).toBeVisible();
  await expect(page.getByText('Qualquer pessoa que alcance esta aplicação')).toBeVisible();

  await page.getByRole('button', { name: 'Fechar o registo' }).click();
  await expect(page.getByText('Fechado', { exact: true })).toBeVisible();
  await expect(page.getByText('Ninguém consegue criar uma conta nova')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir o registo' })).toBeVisible();
  // The change is saved on the server, not only on the screen: a reload still shows it closed.
  await page.reload();
  await expect(page.getByText('Fechado', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Abrir o registo' }).click();
  await expect(page.getByText('Aberto', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fechar o registo' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Aberto', { exact: true })).toBeVisible();
});

test('uma falha ao carregar é dita, não mostra um ecrã vazio', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);

  await page.route('**/api/v1/instance', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/configuracoes/utilizadores');
  await expect(page.getByRole('alert').filter({ hasText: 'Falha fictícia do servidor.' })).toBeVisible();
});
