import { expect, test } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Perfil (ProfilePage, with the password change).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the password below is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'perfil.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

async function login(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
}

test('o utilizador vê e guarda as preferências do perfil', async ({ page }) => {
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

  await page.goto('/perfil');
  await expect(page.getByRole('heading', { level: 1, name: 'O meu perfil' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Preferências pessoais' })).toBeVisible();
  await expect(page.getByText(ACCOUNT.email, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mudar a palavra-passe' })).toBeVisible();

  await page.getByLabel('Nome de apresentação').fill('Nome sintético novo');
  await page.getByLabel('País').fill('PT');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/profile') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByText('Guardado.', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Nome de apresentação')).toHaveValue('Nome sintético novo');
  await expect(page.getByLabel('País')).toHaveValue('PT');
});

test('a palavra-passe nova e a repetição têm de ser iguais', async ({ page }) => {
  await login(page);
  await page.goto('/perfil');
  await page.getByLabel('Palavra-passe atual').fill(ACCOUNT.password);
  await page.getByLabel('Nova palavra-passe').fill('nova-sintetica-456');
  await page.getByLabel('Repetir a nova').fill('nova-sintetica-789');
  await page.getByRole('button', { name: 'Mudar palavra-passe' }).click();
  await expect(page.getByText('As duas palavras-passe novas não são iguais.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar o perfil é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/profile', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/perfil');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Preferências pessoais' })).toHaveCount(0);
});
