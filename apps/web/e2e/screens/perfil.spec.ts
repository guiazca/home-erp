import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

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

test('o utilizador vê e guarda as preferências do perfil', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'O meu perfil');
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
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'O meu perfil');
  await page.getByLabel('Palavra-passe atual').fill(ACCOUNT.password);
  await page.getByLabel('Nova palavra-passe').fill('nova-sintetica-456');
  await page.getByLabel('Repetir a nova').fill('nova-sintetica-789');
  await page.getByRole('button', { name: 'Mudar palavra-passe' }).click();
  await expect(page.getByText('As duas palavras-passe novas não são iguais.', { exact: true })).toBeVisible();
});

test('quem só pode ler vê o nome de apresentação bloqueado', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'O meu perfil');
  await expect(page.getByRole('heading', { level: 1, name: 'O meu perfil' })).toBeVisible();
  await expect(page.getByLabel('Nome de apresentação')).toBeDisabled();
});

test('uma falha ao carregar o perfil é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/profile', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'O meu perfil');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Preferências pessoais' })).toHaveCount(0);
});
