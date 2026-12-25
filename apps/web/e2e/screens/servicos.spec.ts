import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Contas de serviços (UtilitiesPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the provider name is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'servicos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const PROVIDER = 'Fornecedor sintético';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** Creates an electricity provider through the API the screen uses; the starting state only. */
async function seedProvider(page: Page, name: string): Promise<string> {
  const response = await page.request.post('/api/v1/finance/providers', {
    data: { name, serviceType: 'electricity', country: 'PT' },
  });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { id: string }).id;
}

/** The screen shows one provider at a time: picks the seeded one from the selector. */
async function selectProvider(page: Page, providerId: string): Promise<void> {
  await page.locator('#provider').selectOption(providerId);
}

/** Records a bill of a provider through the API; the starting state only. */
async function seedBill(page: Page, providerId: string, totalAmount: string): Promise<void> {
  const response = await page.request.post('/api/v1/finance/bills', {
    data: {
      providerId,
      periodStart: '2024-01-01',
      periodEnd: '2024-01-31',
      issueDate: '2024-02-05',
      dueDate: '2024-02-20',
      totalAmount,
      currency: 'EUR',
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

test('o utilizador cria um fornecedor e vê as suas faturas vazias', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await goToScreen(page, 'Contas de serviços');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas de serviços' })).toBeVisible();
  await expect(page.getByText('Ainda não há fornecedores.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo fornecedor', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(PROVIDER);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/providers') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: PROVIDER })).toBeVisible();
  await expect(page.getByText('Ainda não há faturas deste fornecedor.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar os fornecedores é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/providers', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/servicos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há fornecedores.', { exact: true })).toHaveCount(0);
});

test.describe('fornecedor', () => {
  test('sem nome, o fornecedor não é criado', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas de serviços');
    await page.getByRole('button', { name: 'Novo fornecedor', exact: true }).click();
    // Count the requests that would create a provider: an empty name must send none of them.
    const providerPosts: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/v1/finance/providers') && request.method() === 'POST') providerPosts.push(request.url());
    });
    await page.getByRole('button', { name: 'Criar fornecedor', exact: true }).click();
    // The browser refuses the empty required name: the form stays open and nothing is created.
    await expect(page.getByLabel('Nome', { exact: true })).toHaveJSProperty('validity.valueMissing', true);
    await expect(page.getByRole('heading', { level: 2, name: 'Novo fornecedor' })).toBeVisible();
    expect(providerPosts).toHaveLength(0);
  });

  test('«Cancelar» fecha o formulário de fornecedor sem o criar', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas de serviços');
    await page.getByRole('button', { name: 'Novo fornecedor', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Fornecedor cancelado');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByLabel('Nome', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('option', { name: /Fornecedor cancelado/ })).toHaveCount(0);
  });

  test('sair com o formulário preenchido pede confirmação; «Descartar» sai', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Contas de serviços');
    await page.getByRole('button', { name: 'Novo fornecedor', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Rascunho de fornecedor');

    await goToScreen(page, 'Dashboard');
    const dialog = page.getByRole('dialog', { name: 'Sair sem guardar?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    // The draft is gone: opening the form again shows an empty name.
    await goToScreen(page, 'Contas de serviços');
    await page.getByRole('button', { name: 'Novo fornecedor', exact: true }).click();
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('');
  });
});

test.describe('faturas', () => {
  test('o utilizador regista uma fatura e vê-a na lista do fornecedor', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const providerId = await seedProvider(page, 'Fornecedor com fatura');
    await goToScreen(page, 'Contas de serviços');
    await selectProvider(page, providerId);
    await expect(page.getByRole('heading', { level: 2, name: 'Fornecedor com fatura' })).toBeVisible();

    await page.getByRole('button', { name: 'Registar fatura', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: /Registar fatura — Fornecedor com fatura/ })).toBeVisible();
    await page.getByLabel('Início do período', { exact: true }).fill('2024-03-01');
    await page.getByLabel('Fim do período', { exact: true }).fill('2024-03-31');
    await page.getByLabel('Data de emissão', { exact: true }).fill('2024-04-05');
    await page.getByLabel('Vencimento', { exact: true }).fill('2024-04-20');
    await page.getByLabel('Total', { exact: true }).fill('87,40');
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/bills') && r.request().method() === 'POST' && r.ok()),
      page.getByRole('button', { name: 'Registar fatura', exact: true }).last().click(),
    ]);
    await expect(page.getByText('Ainda não há faturas deste fornecedor.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: /87,40/ }).first()).toBeVisible();
  });

  test('sem total, a fatura não é enviada e o formulário fica aberto com as datas', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const providerId = await seedProvider(page, 'Fornecedor sem total');
    await goToScreen(page, 'Contas de serviços');
    await selectProvider(page, providerId);
    await page.getByRole('button', { name: 'Registar fatura', exact: true }).click();
    await page.getByLabel('Início do período', { exact: true }).fill('2024-05-01');
    await page.getByLabel('Fim do período', { exact: true }).fill('2024-05-31');
    await page.getByLabel('Data de emissão', { exact: true }).fill('2024-06-05');
    await page.getByLabel('Vencimento', { exact: true }).fill('2024-06-20');

    // Count the requests that would create a bill: a missing total must send none of them.
    const billPosts: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/v1/finance/bills') && request.method() === 'POST') billPosts.push(request.url());
    });
    await page.getByRole('button', { name: 'Registar fatura', exact: true }).last().click();
    // The browser's own validation stops the submit at the click: the empty total is the reason.
    await expect(page.getByLabel('Total', { exact: true })).toHaveJSProperty('validity.valueMissing', true);

    expect(billPosts).toHaveLength(0);
    await expect(page.getByRole('heading', { level: 2, name: /Registar fatura —/ })).toBeVisible();
    // The total is the field that stays empty; the dates the user typed are still there.
    await expect(page.getByLabel('Total', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Início do período', { exact: true })).toHaveValue('2024-05-01');
    await expect(page.getByLabel('Vencimento', { exact: true })).toHaveValue('2024-06-20');
  });

  test('a lista de faturas mostra o total de cada fatura', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const providerId = await seedProvider(page, 'Fornecedor com lista');
    await seedBill(page, providerId, '64.20');
    await goToScreen(page, 'Contas de serviços');
    await selectProvider(page, providerId);
    await expect(page.getByRole('row').filter({ hasText: /64,20/ }).first()).toBeVisible();
  });

  test('uma falha ao carregar a lista de faturas é dita e pode tentar-se de novo', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const providerId = await seedProvider(page, 'Fornecedor com falha de lista');
    await seedBill(page, providerId, '40.00');
    let fail = true;
    await page.route('**/api/v1/finance/bills/list/**', (route) => {
      if (!fail) return route.continue();
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia das faturas.' }),
      });
    });
    await goToScreen(page, 'Contas de serviços');
    await selectProvider(page, providerId);
    await expect(page.getByText('Não foi possível carregar as faturas.', { exact: false })).toBeVisible();
    fail = false;
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/v1/finance/bills/list/') && r.ok()),
      page.getByRole('button', { name: 'Tentar novamente', exact: true }).click(),
    ]);
    await expect(page.getByRole('row').filter({ hasText: /40,00/ }).first()).toBeVisible();
  });

  test('quem só pode ler não vê «Novo fornecedor» nem «Registar fatura»', async ({ page }) => {
    // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
    await loginAs(page, ACCOUNT);
    const providerId = await seedProvider(page, 'Fornecedor só de leitura');
    await seedBill(page, providerId, '55.00');
    await page.route('**/api/v1/auth/me', async (route) => {
      const response = await route.fetch();
      const me = await response.json();
      await route.fulfill({ response, json: { ...me, readOnly: true } });
    });
    // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
    await page.goto('/');
    await goToScreen(page, 'Contas de serviços');
    await selectProvider(page, providerId);
    await expect(page.getByRole('heading', { level: 2, name: 'Fornecedor só de leitura' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo fornecedor', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Registar fatura', exact: true })).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: /55,00/ }).first()).toBeVisible();
  });
});

test('o consumo com muitos algarismos mostra-se exato, sem arredondar pelo caminho', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const providerId = await seedProvider(page, 'Fornecedor de consumo sintético');
  // 17 significant digits in the consumption shown in the table: a JavaScript number cannot hold them exactly.
  const response = await page.request.post('/api/v1/finance/bills', {
    data: {
      providerId,
      periodStart: '2024-01-01',
      periodEnd: '2024-01-31',
      issueDate: '2024-02-05',
      dueDate: '2024-02-20',
      totalAmount: '100.00',
      currency: 'EUR',
      consumption: '12345678901234.567',
      consumptionUnit: 'kWh',
      readingKind: 'ACTUAL',
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();

  await goToScreen(page, 'Contas de serviços');
  await selectProvider(page, providerId);
  const panel = page.locator('section.consumo-section').filter({ has: page.getByRole('heading', { level: 2, name: 'Consumo por dia' }) });
  await expect(
    panel.getByRole('cell', { name: /^12[\s\u00a0\u202f]345[\s\u00a0\u202f]678[\s\u00a0\u202f]901[\s\u00a0\u202f]234,567\s*kWh$/ }),
  ).toBeVisible();
});
