import { expect, test } from './coverage.fixture';
import { loginAs } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Contratos → formulário de contrato (ContractTermsFields).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the provider name is a test value.
// Not run yet: the owner runs the whole Playwright suite at the end of the work.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
// Order dependency (documented): Later tests use the contract created by an earlier test: run the whole file, not one test with --grep.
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

test('o formulário de contrato mostra os campos da fidelização e as suas ajudas (o cálculo da data não é verificado aqui)', async ({
  page,
}) => {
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
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/providers') && r.request().method() === 'POST' && r.ok()),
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

function isoDays(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

test('um contrato criado no ecrã aparece na lista com o desconto e o link do documento', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.request.post('/api/v1/finance/providers', { data: { name: 'Fornecedor de internet sintético' } });
  await goToScreen(page, 'Contratos');

  await page.getByRole('button', { name: 'Novo contrato', exact: true }).click();
  await page.getByLabel('Fornecedor', { exact: true }).selectOption({ label: 'Fornecedor de internet sintético' });
  await page.getByLabel('Nome do contrato', { exact: true }).fill('Internet sintética');
  await page.getByLabel('Valor por período, sem desconto', { exact: true }).fill('40,00');
  await page.getByLabel('Desconto por período', { exact: true }).fill('5,00');
  await page.getByLabel('Ligação ao documento', { exact: true }).fill('https://example.com/contrato-sintetico.pdf');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/contracts') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar contrato', exact: true }).click(),
  ]);

  // The form closes and the list shows the contract with its discount and its document link.
  await expect(page.getByRole('heading', { level: 2, name: 'Novo contrato', exact: true })).toHaveCount(0);
  const row = page.getByRole('row').filter({ hasText: 'Internet sintética' });
  await expect(row).toContainText(/desconto\s*5,00\s*€/);
  await expect(row.getByRole('link', { name: 'Abrir contrato', exact: true })).toHaveAttribute(
    'href',
    'https://example.com/contrato-sintetico.pdf',
  );
});

test('editar o preço de um contrato pede a data em que passa a valer; o histórico de preços regista-a', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Contratos');
  const row = page.getByRole('row').filter({ hasText: 'Internet sintética' });

  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar contrato', exact: true })).toBeVisible();
  await page.getByLabel('Valor por período, sem desconto', { exact: true }).fill('45,00');

  // A price change asks from which date the new price is valid.
  await expect(page.getByLabel('Novo preço válido a partir de', { exact: true })).toBeVisible();
  await page.getByLabel('Novo preço válido a partir de', { exact: true }).fill(isoDays(1));
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/contracts\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  await goToScreen(page, 'Contratos');
  await page.getByRole('row').filter({ hasText: 'Internet sintética' }).getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByText('Preços por data de início (2)', { exact: true })).toBeVisible();
  await expect(page.getByText('Histórico de alterações (', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar contrato', exact: true })).toHaveCount(0);
});

test('«Conferir cobranças» abre a secção do contrato, com o aviso de que as faturas se registam em Contas de serviços', async ({
  page,
}) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Contratos');
  await page
    .getByRole('row')
    .filter({ hasText: 'Internet sintética' })
    .getByRole('button', { name: 'Conferir cobranças', exact: true })
    .click();

  const section = page.getByRole('region', { name: 'Cobranças de Internet sintética', exact: true });
  await expect(section).toBeVisible();
  await expect(
    section.getByText('As faturas registam-se em «Contas de serviços», escolhendo este contrato.', { exact: false }),
  ).toBeVisible();
  await expect(section.getByLabel('Com fatura', { exact: false })).toBeVisible();
});

test('um contrato de valor variável mostra «Variável» em vez de um montante', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.request.post('/api/v1/finance/providers', { data: { name: 'Fornecedor de variável sintético' } });
  await goToScreen(page, 'Contratos');
  await page.getByRole('button', { name: 'Novo contrato', exact: true }).click();
  await page.getByLabel('Fornecedor', { exact: true }).selectOption({ label: 'Fornecedor de variável sintético' });
  await page.getByLabel('Nome do contrato', { exact: true }).fill('Energia sintética');
  await page.getByLabel('Natureza', { exact: true }).selectOption('VARIABLE');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/contracts') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar contrato', exact: true }).click(),
  ]);
  await expect(page.getByRole('row').filter({ hasText: 'Energia sintética' })).toContainText('Variável');
});
