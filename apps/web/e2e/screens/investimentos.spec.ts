import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { viewerPage } from './viewer.helper';
import { stubReadOnlyMe } from './readonly.helper';

// Screen test: Investimentos (InvestmentsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'investimentos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const PORTFOLIO = 'Carteira sintética';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o utilizador cria uma carteira e vê-a na lista', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Investimentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Investimentos' })).toBeVisible();
  await expect(page.getByText('Ainda não há carteiras.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há ativos.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Nova carteira', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(PORTFOLIO);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/investments/portfolios') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('cell', { name: new RegExp(PORTFOLIO) }).first()).toBeVisible();
  await expect(page.getByText('Ainda não há carteiras.', { exact: true })).toHaveCount(0);
});

test('quem só pode ler não vê ações de criar carteira nem de criar ativo', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await stubReadOnlyMe(page);
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Investimentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Investimentos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nova carteira', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Novo ativo', exact: true })).toHaveCount(0);
});

test('uma falha ao carregar as carteiras é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/investments/portfolios', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Investimentos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há carteiras.', { exact: true })).toHaveCount(0);
});

function isoDays(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

test('um ativo de renda fixa cria-se, aparece na lista e sai com o filtro de outra classe', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Investimentos');
  await page.getByRole('button', { name: 'Novo ativo', exact: true }).click();

  const form = page.locator('form').filter({ hasText: 'Novo ativo' });
  await expect(form).toBeVisible();
  await form.getByLabel('Classe', { exact: true }).selectOption('CDB');
  await form.getByLabel('Nome', { exact: true }).fill('CDB sintético');
  await form.getByLabel('Emissor', { exact: true }).fill('Banco sintético');
  await form.getByLabel('Vencimento', { exact: true }).fill(isoDays(365));
  await form.getByLabel('Indexador (texto)', { exact: true }).fill('CDI');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/investments/assets') && r.request().method() === 'POST' && r.ok()),
    form.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  const row = page.getByRole('row').filter({ hasText: 'CDB sintético' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('CDB');

  // The class filter hides a fixed-income asset when another class is chosen.
  const classFilter = page.getByLabel('Classe', { exact: true }).last();
  await classFilter.selectOption('ACAO');
  await expect(classFilter).toHaveValue('ACAO');
  // Positive control: the list is still rendered with the filter on (not an error or a blank screen).
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'CDB sintético' })).toHaveCount(0);
});

test('uma carteira edita-se, arquiva-se com confirmação e volta a ativar-se a partir das arquivadas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Investimentos');

  await page.getByRole('row').filter({ hasText: PORTFOLIO }).getByRole('button', { name: 'Editar', exact: true }).click();
  const form = page.locator('form').filter({ hasText: 'Editar carteira' });
  await form.getByLabel('Nome', { exact: true }).fill('Carteira renomeada');
  await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/investments\/portfolios\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok(),
    ),
    form.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('row').filter({ hasText: 'Carteira renomeada' })).toBeVisible();

  await page.getByRole('row').filter({ hasText: 'Carteira renomeada' }).getByRole('button', { name: 'Arquivar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Arquivar a carteira "Carteira renomeada"?', { exact: true })).toBeVisible();
  await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/investments\/portfolios\/[^/]+\/archive$/.test(r.url()) && r.request().method() === 'POST' && r.ok(),
    ),
    dialog.getByRole('button', { name: 'Arquivar', exact: true }).click(),
  ]);
  await expect(page.getByRole('row').filter({ hasText: 'Carteira renomeada' })).toHaveCount(0);

  await page.getByLabel('Mostrar arquivadas', { exact: false }).check();
  const archived = page.getByRole('row').filter({ hasText: 'Carteira renomeada' });
  await expect(archived).toBeVisible();
  await archived.getByRole('button', { name: 'Reativar', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Reativar a carteira "Carteira renomeada"?', { exact: true })).toBeVisible();
  await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/investments\/portfolios\/[^/]+\/reactivate$/.test(r.url()) && r.request().method() === 'POST' && r.ok(),
    ),
    page.getByRole('dialog').getByRole('button', { name: 'Reativar', exact: true }).click(),
  ]);
  // Reactivated: the row now offers «Arquivar» again instead of «Reativar».
  await expect(
    page.getByRole('row').filter({ hasText: 'Carteira renomeada' }).getByRole('button', { name: 'Arquivar', exact: true }),
  ).toBeVisible();
});

test('«Cancelar» no formulário de ativo fecha-o sem criar nada', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Investimentos');
  await page.getByRole('button', { name: 'Novo ativo', exact: true }).click();
  const form = page.locator('form').filter({ hasText: 'Novo ativo' });
  await form.getByLabel('Nome', { exact: true }).fill('Ativo que não deve existir');
  // The new-asset form has no cancel button of its own: the section's toggle closes it.
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.locator('form').filter({ hasText: 'Novo ativo' })).toHaveCount(0);
  await expect(page.getByText('Ativo que não deve existir', { exact: true })).toHaveCount(0);
});

test('um leitor não cria carteira pela API: o servidor recusa, não só o ecrã', async ({ page, browser }) => {
  await loginAs(page, ACCOUNT);
  const viewer = await viewerPage(page, browser, {
    email: 'leitor.investimentos.teste@example.com',
    password: 'palavra-passe-fake-leitor-123',
    displayName: 'Leitor sintético',
  });
  const refused = await viewer.request.post('/api/v1/finance/investments/portfolios', { data: { name: 'Carteira do leitor' } });
  expect(refused.status()).toBe(403);

  const list = await page.request.get('/api/v1/finance/investments/portfolios');
  expect(await list.text()).not.toContain('Carteira do leitor');
});
