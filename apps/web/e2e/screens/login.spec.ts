import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: entry and registration (LoginPage).
// Starts from an empty development database. Synthetic data only.

const APP_URL = process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}`;
test.use({ baseURL: APP_URL });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de entrada',
  household: 'Agregado sintético de entrada',
  email: 'entrada.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('cria a primeira conta e a casa pelo ecrã de registo', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Entrar na sua casa', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(page.getByText('Criar a sua casa', { exact: true })).toBeVisible();
  await expect(page.getByText('Mínimo de 12 caracteres.')).toBeVisible();
  // The installation language is chosen once, here, when the first account is created (#449, #460).
  await expect(page.getByLabel('Idioma da instalação', { exact: true })).toBeVisible();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
  ]);
});

test('uma palavra-passe errada mostra o erro do servidor; a conta criada entra', async ({ browser }) => {
  // Fresh context: no session from the registration above.
  const context = await browser.newContext({ baseURL: APP_URL });
  const fresh = await context.newPage();
  await fresh.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Não autorizado', status: 401, detail: 'Falha fictícia de credenciais.' }),
    }),
  );
  await fresh.goto('/');
  await fresh.getByLabel('Email').fill(ACCOUNT.email);
  await fresh.getByLabel('Palavra-passe').fill('errada-sintetica-123');
  await fresh.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(fresh.getByRole('alert')).toHaveText('Falha fictícia de credenciais.');
  await expect(fresh.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');

  // The real credentials, without the stub.
  await fresh.unroute('**/api/v1/auth/login');
  await fresh.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    fresh.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    fresh.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
  await expect(fresh.getByLabel('Palavra-passe')).toBeHidden();
  await context.close();
});

test('a página de entrada mostra o logótipo da marca', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Home ERP', exact: true })).toBeVisible();
});
