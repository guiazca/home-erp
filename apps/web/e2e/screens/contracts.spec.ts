import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Contratos → formulário de contrato (ContractTermsFields).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the provider name is a test value.
// Not run yet: the owner runs the whole Playwright suite at the end of the work.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'contrato.condicoes.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const PROVIDER = 'Fornecedor sintético';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o formulário de contrato mostra as condições e a fidelização calcula a data', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta' }).click(),
  ]);

  // A contract needs an active provider first.
  await page.goto('/contratos');
  await page.getByLabel('Nome do novo fornecedor').fill(PROVIDER);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/providers') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click(),
  ]);

  await page.getByRole('button', { name: 'Novo contrato', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Novo contrato', exact: true })).toBeVisible();

  // The terms labels, as the screen shows them for a new contract.
  await expect(page.getByLabel('Diferença tolerada (sem alerta)', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Início', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Fim', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Pré-aviso (dias)', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Renovação automática', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Ligação ao documento', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Referência de cliente', { exact: true })).toBeVisible();
  // The state select only exists when editing an existing contract.
  await expect(page.getByLabel('Estado', { exact: true })).toHaveCount(0);

  // A fixed lock-in computes its end from the start date on save: the hint says so.
  const lockPreset = page.getByLabel('Fidelização', { exact: true });
  const lockIn = page.getByLabel('Fim da fidelização', { exact: true });
  await expect(lockIn).toBeDisabled();

  await lockPreset.selectOption({ label: '12 meses' });
  await expect(page.getByText('Calculada a partir da data de início ao guardar.', { exact: true })).toBeVisible();
  await expect(lockIn).toBeDisabled();

  // A typed date unlocks the field and removes the hint.
  await lockPreset.selectOption({ label: 'Data personalizada' });
  await expect(lockIn).toBeEnabled();
  await expect(page.getByText('Calculada a partir da data de início ao guardar.', { exact: true })).toHaveCount(0);

  // No lock-in: no hint and the field stays disabled.
  await lockPreset.selectOption({ label: 'Sem fidelização' });
  await expect(lockIn).toBeDisabled();
  await expect(page.getByText('Calculada a partir da data de início ao guardar.', { exact: true })).toHaveCount(0);
});
