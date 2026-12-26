import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: the home screen (AppsPage, /): one square per application, the menu of one
// application at a time, the person's own first screen, and switching an application off.
// Starts from an empty development database. The first user is created through the app's own
// registration, so it is the instance administrator. Synthetic data only: the password below
// is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'inicio.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('depois de entrar, a pessoa vê um quadrado por módulo e um clique entra nele', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await expect(page.getByRole('heading', { level: 1, name: 'Módulos', exact: true })).toBeVisible();
  const board = page.getByRole('main');
  await expect(board.getByRole('link', { name: 'Financeiro', exact: true })).toBeVisible();
  await expect(board.getByRole('link', { name: 'Seguidor de preços', exact: true })).toBeVisible();

  const menu = page.getByRole('navigation', { name: 'Principal', exact: true });
  // On the home screen the menu is the platform's: no application is mixed in.
  await expect(menu.getByRole('link', { name: 'O meu perfil', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Transações', exact: true })).toHaveCount(0);

  await board.getByRole('link', { name: 'Financeiro', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveURL(/\/financeiro$/);
});

test('dentro de um módulo, o menu mostra só esse módulo e o caminho de volta', async ({ page }) => {
  await registerOrLogin(page);
  await goToScreen(page, 'Contas');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();

  const menu = page.getByRole('navigation', { name: 'Principal', exact: true });
  await expect(menu.getByRole('link', { name: 'Transações', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'O meu perfil', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Seguidor de preços', exact: true })).toHaveCount(0);

  await menu.getByRole('link', { name: 'Todos os módulos', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Módulos', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('cada pessoa escolhe a sua página inicial: com o painel do Financeiro, a raiz abre-o', async ({ page }) => {
  await registerOrLogin(page);
  await goToScreen(page, 'O meu perfil');
  await page.getByLabel('Página inicial').selectOption({ label: 'Dashboard' });
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/profile') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveURL(/\/financeiro$/);

  // Back to the default, so the tests below start on the home screen.
  await goToScreen(page, 'O meu perfil');
  await page.getByLabel('Página inicial').selectOption({ label: 'Ecrã inicial, para escolher o módulo' });
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/profile') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Módulos', exact: true })).toBeVisible();
});

test('o administrador desativa um módulo: o quadrado desaparece, as páginas dizem-no, e ativar repõe tudo', async ({ page }) => {
  await registerOrLogin(page);
  await page.goto('/');
  const board = page.getByRole('main');
  await page.getByText('Gerir módulos', { exact: true }).click();
  const finance = board.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'Financeiro', exact: true }) });

  await finance.getByRole('button', { name: 'Desativar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Desativar Financeiro?' });
  await expect(dialog).toContainText('Os dados ficam guardados');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/apps/finance/deactivate') && r.ok()),
    dialog.getByRole('button', { name: 'Desativar', exact: true }).click(),
  ]);
  await expect(finance.getByText('Desativado', { exact: true })).toBeVisible();
  await expect(board.getByRole('link', { name: 'Financeiro', exact: true })).toHaveCount(0);

  // A page of the application says so instead of showing refusals.
  await page.goto('/contas');
  await expect(page.getByRole('heading', { level: 1, name: 'Financeiro não está ativo' })).toBeVisible();
  // The server refuses its routes, whatever the interface shows.
  const refused = await page.request.get('/api/v1/finance/accounts');
  expect(refused.status()).toBe(403);

  await page.getByRole('link', { name: 'Ver os módulos', exact: true }).click();
  await page.getByText('Gerir módulos', { exact: true }).click();
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/apps/finance/install') && r.ok()),
    finance.getByRole('button', { name: 'Ativar', exact: true }).click(),
  ]);
  await expect(board.getByRole('link', { name: 'Financeiro', exact: true })).toBeVisible();
  expect((await page.request.get('/api/v1/finance/accounts')).status()).toBe(200);
});

/** The first test registers the account; the others sign in with it through the API. */
async function registerOrLogin(page: import('@playwright/test').Page): Promise<void> {
  const login = await page.request.post('/api/v1/auth/login', { data: { email: ACCOUNT.email, password: ACCOUNT.password } });
  expect(login.ok(), `login recusado: HTTP ${login.status()}`).toBeTruthy();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Módulos', exact: true })).toBeVisible();
}
