import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Contratos (ContractsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the provider and contract names are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'contratos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const PROVIDER = 'Fornecedor sintético';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** Creates a provider through the API the screen uses; the starting state only. */
async function seedProvider(page: Page, name: string): Promise<string> {
  const response = await page.request.post('/api/v1/finance/providers', { data: { name } });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { id: string }).id;
}

/** The providers panel opens from its own button; the panel is open on an empty household. */
async function openProviders(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Fornecedores', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Fornecedores' })).toBeVisible();
}

test('o utilizador cria um fornecedor e vê o aviso para criar contrato', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await goToScreen(page, 'Contratos');
  await expect(page.getByRole('heading', { level: 1, name: 'Contratos' })).toBeVisible();
  // With no provider yet, the provider panel is open and the empty state asks for one first.
  await expect(page.getByText('Crie primeiro um fornecedor.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo contrato', exact: true })).toBeDisabled();

  await page.getByLabel('Nome do novo fornecedor').fill(PROVIDER);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/providers') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click(),
  ]);
  await expect(page.getByText(PROVIDER, { exact: false }).first()).toBeVisible();
  await expect(page.getByText('0 contrato(s) · 0 fatura(s)', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo contrato', exact: true })).toBeEnabled();
});

test('uma falha ao carregar os contratos é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/contracts', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/contratos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há contratos.', { exact: true })).toHaveCount(0);
});

test.describe('fornecedores', () => {
  test('sem nome, o fornecedor não é criado', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contratos');
    await openProviders(page);
    const before = await page.getByRole('row').count();
    await page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click();
    // The browser refuses the empty required name: the panel stays and no row is added.
    await expect(page.getByLabel('Nome do novo fornecedor')).toBeVisible();
    await expect(page.getByRole('row')).toHaveCount(before);
  });

  test('editar o nome de um fornecedor guarda a alteração', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedProvider(page, 'Fornecedor a renomear');
    await goToScreen(page, 'Contratos');
    await openProviders(page);
    const row = page.getByRole('row').filter({ hasText: 'Fornecedor a renomear' });
    await row.getByRole('button', { name: 'Editar', exact: true }).click();
    await expect(page.getByLabel('Nome (a editar)')).toHaveValue('Fornecedor a renomear');
    await page.getByLabel('Nome (a editar)').fill('Fornecedor renomeado');
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/finance\/providers\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
      page.getByRole('button', { name: 'Guardar', exact: true }).click(),
    ]);
    await expect(page.getByRole('row').filter({ hasText: 'Fornecedor renomeado' })).toBeVisible();
    await expect(page.getByLabel('Nome do novo fornecedor')).toBeVisible();
  });

  test('«Cancelar» na edição não guarda o nome escrito', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedProvider(page, 'Fornecedor sem alteração');
    await goToScreen(page, 'Contratos');
    await openProviders(page);
    await page
      .getByRole('row')
      .filter({ hasText: 'Fornecedor sem alteração' })
      .getByRole('button', { name: 'Editar', exact: true })
      .click();
    await page.getByLabel('Nome (a editar)').fill('Nome que não deve ficar');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByLabel('Nome do novo fornecedor')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Fornecedor sem alteração' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Nome que não deve ficar' })).toHaveCount(0);
  });

  test('arquivar um fornecedor desativa «Novo contrato»; reativá-lo volta a ativar', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    // Earlier tests left active providers behind: archive them so only this one decides the button.
    const existing = (await (await page.request.get('/api/v1/finance/providers')).json()) as { id: string; isActive: boolean }[];
    for (const p of existing.filter((p) => p.isActive)) {
      await page.request.patch(`/api/v1/finance/providers/${p.id}`, { data: { isActive: false } });
    }
    await seedProvider(page, 'Fornecedor a arquivar');
    await goToScreen(page, 'Contratos');
    await openProviders(page);
    const row = page.getByRole('row').filter({ hasText: 'Fornecedor a arquivar' });

    await row.getByRole('button', { name: 'Arquivar', exact: true }).click();
    await expect(row.getByText('Arquivado', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo contrato', exact: true })).toBeDisabled();

    await row.getByRole('button', { name: 'Reativar', exact: true }).click();
    await expect(row.getByText('Arquivado', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Novo contrato', exact: true })).toBeEnabled();
  });

  test('sair do formulário de fornecedor com texto pede confirmação; «Descartar» sai', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contratos');
    await openProviders(page);
    await page.getByLabel('Nome do novo fornecedor').fill('Rascunho de fornecedor');

    await goToScreen(page, 'Dashboard');
    const dialog = page.getByRole('dialog', { name: 'Sair sem guardar?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    // The draft is gone: the provider form opens again empty.
    await goToScreen(page, 'Contratos');
    await openProviders(page);
    await expect(page.getByLabel('Nome do novo fornecedor')).toHaveValue('');
  });
});

test('quem só pode ler não vê criar contrato, criar fornecedor nem editar', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await seedProvider(page, 'Fornecedor só de leitura');
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Contratos');
  await expect(page.getByRole('heading', { level: 1, name: 'Contratos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo contrato', exact: true })).toHaveCount(0);
  await openProviders(page);
  await expect(page.getByLabel('Nome do novo fornecedor')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Arquivar', exact: true })).toHaveCount(0);
});

test('o histórico do fornecedor diz o que mudou, pelo nome do campo, sem mostrar o valor novo', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedProvider(page, 'Fornecedor com histórico');
  await goToScreen(page, 'Contratos');
  await openProviders(page);

  const row = page.getByRole('row').filter({ hasText: 'Fornecedor com histórico' });
  await row.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Histórico', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(row.getByText('Fornecedor criado', { exact: false })).toBeVisible();

  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Nome (a editar)').fill('Nome novo confidencial');
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/providers\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  // The row now has the new name; open its history again if the save closed it.
  const renamed = page.getByRole('row').filter({ hasText: 'Nome novo confidencial' });
  const toggle = renamed.getByRole('button', { name: 'Histórico', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(renamed.getByText('Dados alterados (nome', { exact: false })).toBeVisible();
  await expect(renamed.getByText('Fornecedor criado', { exact: false })).toBeVisible();
  // Field names only, never the values: the new name must not appear in the history entries.
  await expect(page.getByRole('listitem').filter({ hasText: 'Dados alterados' })).not.toContainText('Nome novo confidencial');
});

// Renaming a supplier records only the name as changed. The entry reads
// «<date> — Dados alterados (nome)», so the match is on the field list, not the whole text.
test('renomear um fornecedor regista só o campo nome como alterado', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedProvider(page, 'Fornecedor só com nome');
  await goToScreen(page, 'Contratos');
  await openProviders(page);
  const row = page.getByRole('row').filter({ hasText: 'Fornecedor só com nome' });
  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Nome (a editar)').fill('Fornecedor só renomeado');
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/providers\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  const renamed = page.getByRole('row').filter({ hasText: 'Fornecedor só renomeado' });
  const toggle = renamed.getByRole('button', { name: 'Histórico', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const entry = renamed.getByText('Dados alterados', { exact: false });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('Dados alterados (nome)');
  await expect(entry).not.toContainText(/tipo de serviço|país|notas|estado/);
});

test('editar o tipo de serviço e o país de um fornecedor guarda-os; o país fica em maiúsculas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedProvider(page, 'Fornecedor a classificar');
  await goToScreen(page, 'Contratos');
  await openProviders(page);
  const row = page.getByRole('row').filter({ hasText: 'Fornecedor a classificar' });
  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Tipo de serviço', { exact: true }).fill('Eletricidade sintética');
  await page.getByLabel('País (2 letras)', { exact: true }).fill('br');
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/providers\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  const saved = page.getByRole('row').filter({ hasText: 'Fornecedor a classificar' });
  // The row does not show the service type: the value is checked when the form opens again.
  await saved.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByLabel('Tipo de serviço', { exact: true })).toHaveValue('Eletricidade sintética');
  await expect(page.getByLabel('País (2 letras)', { exact: true })).toHaveValue('BR');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
});
