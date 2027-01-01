import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { stubReadOnlyMe } from './readonly.helper';

// Screen test: Perfil (ProfilePage, with the password change).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the password below is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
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
  await stubReadOnlyMe(page);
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

test('cada pessoa escolhe o seu idioma, e sem escolha fica o da instalação (ADR-0064)', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'O meu perfil');
  const language = page.getByLabel('Idioma', { exact: true });
  await expect(language).toHaveValue('');
  await expect(language.locator('option').first()).toHaveText('O da instalação (pt-PT)');

  const save = async (value: string, button: string) => {
    await page.locator('select:has(option[value="pl"])').selectOption(value);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/profile') && r.request().method() === 'PATCH' && r.ok()),
      page.getByRole('button', { name: button, exact: true }).click(),
    ]);
  };
  await save('en', 'Guardar');
  await expect(page.getByLabel('Language', { exact: true })).toHaveValue('en');
  // Back to the installation's, which the next test reads.
  await save('', 'Save');
  await expect(page.getByLabel('Idioma', { exact: true })).toHaveValue('');
});

// Last in the file: it changes the password the other tests above log in with.
test('mudar a palavra-passe: a atual errada é recusada; com a certa, a outra sessão termina e a nova entra', async ({ page, browser }) => {
  const newPassword = 'nova-palavra-passe-fake-456';
  await loginAs(page, ACCOUNT);
  // A second session of the same person, opened before the change: it must end with it.
  const other = await browser.newContext({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
  const otherPage = await other.newPage();
  await loginAs(otherPage, ACCOUNT);

  await goToScreen(page, 'O meu perfil');
  await page.getByLabel('Palavra-passe atual').fill('errada-sintetica-123');
  await page.getByLabel('Nova palavra-passe').fill(newPassword);
  await page.getByLabel('Repetir a nova').fill(newPassword);
  await page.getByRole('button', { name: 'Mudar palavra-passe', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'A palavra-passe atual não está correta.' })).toBeVisible();

  await page.getByLabel('Palavra-passe atual').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/password') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Mudar palavra-passe', exact: true }).click(),
  ]);
  await expect(page.getByText(/^Palavra-passe alterada\. Outras sessões terminadas: /)).toBeVisible();

  // The other session no longer works.
  await otherPage.reload();
  await expect(otherPage.getByText('Entrar na sua casa', { exact: true })).toBeVisible();
  await other.close();

  // This session ends from the menu, then the old password is refused and the new one works.
  await page.getByRole('button', { name: 'Terminar sessão', exact: true }).click();
  await expect(page.getByText('Entrar na sua casa', { exact: true })).toBeVisible();
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Credenciais inválidas.' })).toBeVisible();
  await page.getByLabel('Palavra-passe').fill(newPassword);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
  await expect(page.getByLabel('Palavra-passe')).toBeHidden();
});
