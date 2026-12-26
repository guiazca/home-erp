import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { viewerPage } from './viewer.helper';

// Screen test: Contas (AccountsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names below are test values.
// Each test creates the accounts it needs with unique names, so the tests do not depend on each other.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'contas.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const VIEWER = {
  email: 'leitor.contas.teste@example.com',
  password: 'palavra-passe-fake-leitor-123',
  displayName: 'Leitor sintético',
};

const TODAY = new Date().toISOString().slice(0, 10);
const TOMORROW = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** Creates an account through the API the page itself uses; the session cookie is shared. */
async function seedAccount(page: Page, data: Record<string, unknown>): Promise<string> {
  const created = await page.request.post('/api/v1/finance/accounts', {
    data: { kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalanceDate: TODAY, ...data },
  });
  expect(created.ok()).toBeTruthy();
  const body = (await created.json()) as { id: string };
  return body.id;
}

/** Records one expense on an account, dated `date`. */
async function seedExpense(page: Page, accountId: string, date: string, key: string) {
  const categories = await page.request.get('/api/v1/finance/categories/flat');
  const list = (await categories.json()) as Array<{ id: string; type: string; parentId: string | null }>;
  const expense = list.find((c) => c.type === 'EXPENSE' && c.parentId);
  if (!expense) throw new Error('Sem categoria de despesa na base de testes.');
  const created = await page.request.post('/api/v1/finance/transactions/expense', {
    data: {
      accountId,
      categoryId: expense.id,
      amount: '12.50',
      currency: 'EUR',
      date,
      description: 'Despesa sintética',
      idempotencyKey: key,
    },
  });
  expect(created.ok()).toBeTruthy();
}

/** The row of an account, found by its name. */
function rowOf(page: Page, name: string) {
  return page.getByRole('row').filter({ hasText: name });
}

test('o utilizador cria, edita e arquiva uma conta', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Contas');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Crie a primeira para começar a registar movimentos.', { exact: true })).toBeVisible();

  // Create.
  await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Conta sintética');
  await page.getByLabel('Instituição', { exact: true }).fill('Banco sintético');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/accounts') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Ativos' })).toBeVisible();
  await expect(page.getByText('Ainda não há contas.', { exact: true })).toHaveCount(0);
  const created = rowOf(page, 'Conta sintética');
  await expect(created).toContainText('Banco sintético');
  await expect(created.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
  await expect(created.getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();

  // Edit: rename and add a note.
  await created.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toBeVisible();
  await page.getByLabel('Nome', { exact: true }).fill('Conta sintética renomeada');
  await page.getByLabel('Notas', { exact: true }).fill('Nota sintética');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/accounts/') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toHaveCount(0);
  const renamed = rowOf(page, 'Conta sintética renomeada');
  await expect(renamed).toBeVisible();

  // Archive: the confirmation names the account and explains what changes.
  await renamed.getByRole('button', { name: 'Arquivar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Arquivar a conta "Conta sintética renomeada"?' });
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
  await page.route('**/api/v1/finance/accounts', (route) =>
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

test.describe('formulário de criação', () => {
  test('o nome é obrigatório: o formulário não é enviado', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas');
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await page.getByLabel('Instituição', { exact: true }).fill('Banco sintético sem nome');
    await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
    // The browser refuses the empty required field: the form stays open and nothing is created.
    await expect(page.getByLabel('Instituição', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Banco sintético sem nome' })).toHaveCount(0);
  });

  test('a moeda tem três letras: uma moeda incompleta não é enviada', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas');
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Conta com moeda curta');
    await page.getByLabel('Moeda', { exact: true }).fill('EU');
    await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await expect(page.getByLabel('Moeda', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Conta com moeda curta' })).toHaveCount(0);
  });

  test('um nome só com espaços é recusado pelo servidor e a mensagem aparece no formulário', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas');
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('   ');
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/accounts') && r.request().method() === 'POST' && r.status() >= 400),
      page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
    ]);
    await expect(page.getByRole('alert')).toContainText('O nome não pode estar vazio.');
    await expect(page.getByLabel('Nome', { exact: true })).toBeVisible();
  });

  test('Cancelar fecha o formulário sem criar a conta', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas');
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Conta cancelada');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByLabel('Nome', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: 'Conta cancelada' })).toHaveCount(0);
  });

  test('sair com o formulário preenchido pede confirmação; Voltar fica, Descartar sai', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas');
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Conta por guardar');

    await goToScreen(page, 'Dashboard');
    const dialog = page.getByRole('dialog', { name: 'Sair sem guardar?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Há alterações que ainda não foram guardadas.');
    await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Conta por guardar');

    await goToScreen(page, 'Dashboard');
    await page.getByRole('dialog', { name: 'Sair sem guardar?' }).getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('editar conta', () => {
  test('o saldo inicial altera-se enquanto a conta não tem movimentos', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedAccount(page, { name: 'Conta sem movimentos', openingBalance: '100.00' });
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta sem movimentos').getByRole('button', { name: 'Editar', exact: true }).click();
    const balance = page.getByLabel('Saldo inicial', { exact: true });
    await expect(balance).toBeVisible();
    await expect(
      page.getByText('A moeda e o tipo não se alteram. O saldo inicial pode ser alterado enquanto a conta não tem movimentos.'),
    ).toBeVisible();
    await balance.fill('250,00');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/finance/accounts/') && r.request().method() === 'PATCH' && r.ok()),
      page.getByRole('button', { name: 'Guardar', exact: true }).click(),
    ]);
    await expect(rowOf(page, 'Conta sem movimentos')).toContainText('250,00');
  });

  test('com movimentos, o saldo inicial fica bloqueado e a razão é dita', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const accountId = await seedAccount(page, { name: 'Conta com movimentos', openingBalance: '100.00' });
    await seedExpense(page, accountId, TODAY, `contas-bloqueio-${Date.now()}`);
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta com movimentos').getByRole('button', { name: 'Editar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toBeVisible();
    await expect(page.getByLabel('Saldo inicial', { exact: true })).toHaveCount(0);
    await expect(
      page.getByText(
        'A moeda e o tipo não se alteram. O saldo inicial já não se altera: a conta tem movimentos e reescreveria o histórico.',
        { exact: true },
      ),
    ).toBeVisible();
  });

  test('uma alteração feita noutro lugar é dita e permite recarregar', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const accountId = await seedAccount(page, { name: 'Conta em conflito' });
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta em conflito').getByRole('button', { name: 'Editar', exact: true }).click();

    // Another change lands first: the stored account moves on, so this form is now stale.
    // The server compares the form's updatedAt exactly, so no wait is needed for the conflict.
    const other = await page.request.patch(`/api/v1/finance/accounts/${accountId}`, { data: { notes: 'Alteração noutro lugar' } });
    expect(other.ok()).toBeTruthy();

    await page.getByLabel('Nome', { exact: true }).fill('Conta em conflito, versão local');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/finance/accounts/') && r.request().method() === 'PATCH' && r.status() === 409),
      page.getByRole('button', { name: 'Guardar', exact: true }).click(),
    ]);
    await expect(page.getByText('Dados desatualizados:', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar e recarregar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toHaveCount(0);
    // The local name must not have been saved: the stored name is the original one, exactly.
    await expect(page.getByRole('cell', { name: 'Conta em conflito', exact: true })).toBeVisible();
    await expect(page.getByText('Conta em conflito, versão local', { exact: false })).toHaveCount(0);
  });

  test('sem nome, Guardar fica desativado', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedAccount(page, { name: 'Conta sem nome no editor' });
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta sem nome no editor').getByRole('button', { name: 'Editar', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('   ');
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
  });

  test('Cancelar fecha o editor e não guarda as alterações', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedAccount(page, { name: 'Conta sem alteração' });
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta sem alteração').getByRole('button', { name: 'Editar', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Nome que não deve ficar');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toHaveCount(0);
    await expect(rowOf(page, 'Conta sem alteração')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Nome que não deve ficar' })).toHaveCount(0);
  });
});

test.describe('arquivar e reativar', () => {
  test('Voltar no diálogo de arquivar não arquiva a conta', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedAccount(page, { name: 'Conta que continua ativa' });
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta que continua ativa').getByRole('button', { name: 'Arquivar', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Arquivar a conta "Conta que continua ativa"?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(rowOf(page, 'Conta que continua ativa').getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();
  });

  test('uma conta arquivada volta a ficar ativa', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const accountId = await seedAccount(page, { name: 'Conta a reativar' });
    const archived = await page.request.post(`/api/v1/finance/accounts/${accountId}/archive`);
    expect(archived.ok()).toBeTruthy();
    await goToScreen(page, 'Contas');
    await rowOf(page, 'Conta a reativar').getByRole('button', { name: 'Reativar', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reativar a conta "Conta a reativar"?' });
    await expect(dialog).toContainText('Volta a aceitar movimentos.');
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/reactivate') && r.request().method() === 'POST' && r.ok()),
      dialog.getByRole('button', { name: 'Reativar', exact: true }).click(),
    ]);
    await expect(rowOf(page, 'Conta a reativar').getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();
  });
});

test('editar a instituição e as notas da conta: guarda, e continuam depois de recarregar', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedAccount(page, { name: 'Conta a editar', institutionName: 'Banco inicial' });
  await goToScreen(page, 'Contas');

  await rowOf(page, 'Conta a editar').getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toBeVisible();
  await page.getByLabel('Instituição', { exact: true }).fill('Banco editado');
  await page.getByLabel('Notas', { exact: true }).fill('Nota editada');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/accounts/') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Editar conta' })).toHaveCount(0);
  await expect(rowOf(page, 'Conta a editar')).toContainText('Banco editado');

  // The change is stored, not just shown: a full reload and the editor show it again.
  await page.reload();
  await rowOf(page, 'Conta a editar').getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByLabel('Instituição', { exact: true })).toHaveValue('Banco editado');
  await expect(page.getByLabel('Notas', { exact: true })).toHaveValue('Nota editada');
});

test('com movimento futuro, a linha mostra o saldo previsto', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const accountId = await seedAccount(page, { name: 'Conta com movimento futuro', openingBalance: '0.00' });
  await seedExpense(page, accountId, TOMORROW, `contas-futuro-${Date.now()}`);
  await goToScreen(page, 'Contas');
  // Opening balance 0,00 and a 12,50 expense tomorrow: the projected balance is -12,50.
  await expect(rowOf(page, 'Conta com movimento futuro')).toContainText(/previsto\s+[-−]\s?12,50/);
});

test('um leitor vê as contas, não vê ações de escrita e o servidor recusa criar uma conta', async ({ page, browser }) => {
  // The owner already exists: earlier tests of this file registered it in the same database.
  await loginAs(page, ACCOUNT);
  await seedAccount(page, { name: 'Conta visível ao leitor' });

  // A real VIEWER member, logged in from a second browser context.
  const viewer = await viewerPage(page, browser, VIEWER);

  await goToScreen(viewer, 'Contas');
  await expect(viewer.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  await expect(rowOf(viewer, 'Conta visível ao leitor')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Nova conta', exact: true })).toHaveCount(0);
  await expect(rowOf(viewer, 'Conta visível ao leitor').getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(rowOf(viewer, 'Conta visível ao leitor').getByRole('button', { name: 'Arquivar', exact: true })).toHaveCount(0);

  // The server decides, not the screen: the same write from the viewer's session is refused.
  const refused = await viewer.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta do leitor', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(refused.status()).toBe(403);

  // And the owner's list shows nothing was created.
  const accounts = await page.request.get('/api/v1/finance/accounts');
  const names = ((await accounts.json()) as { name: string }[]).map((a) => a.name);
  expect(names).not.toContain('Conta do leitor');
});

test('um segundo agregado não vê as contas do primeiro, nem na tela nem na API', async ({ page, browser }) => {
  await loginAs(page, ACCOUNT);
  await seedAccount(page, { name: 'Conta só do primeiro agregado' });

  // A second household, registered in its own browser context: its own session, its own data.
  const context = await browser.newContext({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
  const other = await context.newPage();
  await registerAccount(other, {
    name: 'Outra pessoa sintética',
    household: 'Outro agregado sintético',
    email: 'contas.outro.agregado@example.com',
    password: 'palavra-passe-de-teste-123',
  });

  const api = await other.request.get('/api/v1/finance/accounts');
  expect(await api.text()).not.toContain('Conta só do primeiro agregado');
  await goToScreen(other, 'Contas');
  await expect(other.getByRole('heading', { level: 1, name: 'Contas' })).toBeVisible();
  await expect(rowOf(other, 'Conta só do primeiro agregado')).toHaveCount(0);
  await context.close();
});
