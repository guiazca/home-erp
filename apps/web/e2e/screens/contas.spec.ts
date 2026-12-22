import { expect, test } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Contas (AccountsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'contas.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const NEW_ACCOUNT = 'Conta sintética';
const RENAMED_ACCOUNT = 'Conta sintética renomeada';
const INSTITUTION = 'Banco sintético';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o utilizador cria, edita e arquiva uma conta', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Contas');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Crie a primeira para começar a registar movimentos.', { exact: true })).toBeVisible();

  // Create.
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(NEW_ACCOUNT);
  await page.getByLabel('Instituição', { exact: true }).fill(INSTITUTION);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/accounts') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Ativos' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);
  const created = page.getByRole('row').filter({ hasText: NEW_ACCOUNT });
  await expect(created).toBeVisible();
  await expect(created).toContainText(INSTITUTION);
  await expect(created.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
  await expect(created.getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();

  // Edit: rename and add a note.
  await created.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toBeVisible();
  await page.getByLabel('Nome', { exact: true }).fill(RENAMED_ACCOUNT);
  await page.getByLabel('Notas', { exact: true }).fill('Nota sintética');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/accounts/') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toHaveCount(0);
  const renamed = page.getByRole('row').filter({ hasText: RENAMED_ACCOUNT });
  await expect(renamed).toBeVisible();

  // Archive: the confirmation names the account and explains what changes.
  await renamed.getByRole('button', { name: 'Arquivar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `Arquivar a conta "${RENAMED_ACCOUNT}"?` });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Deixa de aceitar novos movimentos.');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/archive') && r.request().method() === 'POST' && r.ok()),
    dialog.getByRole('button', { name: 'Arquivar', exact: true }).click(),
  ]);
  await expect(dialog).toHaveCount(0);
  await expect(renamed.getByRole('button', { name: 'Reativar', exact: true })).toBeVisible();
});

test('uma falha ao carregar as contas é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/accounts', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Contas');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);
});
