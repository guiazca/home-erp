import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Cartões alimentação (BenefitCardsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the card name is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'beneficios.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const CARD = 'Cartão sintético';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** Creates a benefit card through the API the screen uses; the starting state only. */
async function seedCard(page: Page, name: string, openingBalance = '0.00'): Promise<void> {
  const response = await page.request.post('/api/v1/benefit-cards', {
    data: { name, currency: 'EUR', country: 'PT', openingBalance, openingBalanceDate: new Date().toISOString().slice(0, 10) },
  });
  expect(response.ok()).toBeTruthy();
}

/** The card row of the list, found by the name shown on its button. */
function cardButton(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(name) }).first();
}

test('o utilizador cria um cartão alimentação e vê-o na lista', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await goToScreen(page, 'Cartões alimentação');
  await expect(page.getByRole('heading', { level: 1, name: 'Cartões alimentação' })).toBeVisible();
  await expect(page.getByText('Ainda não há cartões alimentação.', { exact: true })).toBeVisible();
  await expect(page.getByText('Crie um para registar carregamentos e compras.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Novo cartão alimentação' })).toBeVisible();
  await page.getByLabel('Nome', { exact: true }).fill(CARD);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/benefit-cards') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar cartão', exact: true }).click(),
  ]);
  await expect(page.getByRole('button', { name: new RegExp(CARD) }).first()).toBeVisible();
  await expect(page.getByText('Ainda não há cartões alimentação.', { exact: true })).toHaveCount(0);
});

test('uma falha ao carregar os cartões é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/benefit-cards*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/beneficios');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há cartões alimentação.', { exact: true })).toHaveCount(0);
});

test.describe('formulário de cartão', () => {
  test('sem nome, o cartão não é criado', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Cartões alimentação');
    await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
    await page.getByRole('button', { name: 'Criar cartão', exact: true }).click();
    // The browser refuses the empty required name: the form stays open.
    await expect(page.getByRole('heading', { level: 2, name: 'Novo cartão alimentação' })).toBeVisible();
    await expect(page.getByLabel('Nome', { exact: true })).toBeVisible();
  });

  test('«Cancelar» fecha o formulário sem criar o cartão', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Cartões alimentação');
    await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Cartão cancelado');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Novo cartão alimentação' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Cartão cancelado/ })).toHaveCount(0);
  });

  test('sair com o formulário preenchido pede confirmação; «Descartar» sai', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Cartões alimentação');
    await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
    await page.getByLabel('Nome', { exact: true }).fill('Rascunho de cartão');

    await goToScreen(page, 'Dashboard');
    const dialog = page.getByRole('dialog', { name: 'Sair sem guardar?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('cartão existente', () => {
  test('o total em benefícios soma o saldo inicial do cartão', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão com saldo', '120.00');
    await goToScreen(page, 'Cartões alimentação');
    await expect(page.getByText('Total em benefícios EUR', { exact: false })).toBeVisible();
    await expect(page.getByText('Separado do dinheiro no banco', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Cartão com saldo' }).first()).toContainText(/120,00/);
  });

  test('um carregamento regista-se e aumenta o saldo do cartão', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão a carregar', '10.00');
    await goToScreen(page, 'Cartões alimentação');
    await cardButton(page, 'Cartão a carregar').click();
    await expect(page.getByRole('region', { name: 'Detalhe de Cartão a carregar' })).toBeVisible();
    await page.getByRole('button', { name: 'Registar carregamento', exact: true }).click();
    await page.getByLabel('Valor (EUR)', { exact: true }).fill('25,00');
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/benefit-cards\/[^/]+\/top-?ups?$/.test(r.url()) && r.request().method() === 'POST' && r.ok()),
      page.getByRole('button', { name: 'Registar carregamento', exact: true }).last().click(),
    ]);
    await expect(page.getByRole('row').filter({ hasText: 'Cartão a carregar' }).first()).toContainText(/35,00/);
  });

  test('arquivar pede confirmação, e reativar devolve o cartão a ativo', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão a arquivar');
    await goToScreen(page, 'Cartões alimentação');
    await cardButton(page, 'Cartão a arquivar').click();
    const region = page.getByRole('region', { name: 'Detalhe de Cartão a arquivar' });
    await region.getByRole('button', { name: 'Arquivar', exact: true }).click();
    const archive = page.getByRole('dialog', { name: 'Arquivar «Cartão a arquivar»?' });
    await expect(archive).toContainText('Deixa de aceitar movimentos; o saldo e o histórico mantêm-se.');
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/archive') && r.ok()),
      archive.getByRole('button', { name: 'Arquivar', exact: true }).click(),
    ]);
    await expect(region.getByRole('button', { name: 'Reativar', exact: true })).toBeVisible();

    await region.getByRole('button', { name: 'Reativar', exact: true }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/reactivate') && r.ok()),
      page.getByRole('dialog', { name: 'Reativar «Cartão a arquivar»?' }).getByRole('button', { name: 'Reativar', exact: true }).click(),
    ]);
    await expect(region.getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();
  });

  test('quem só pode ler vê o cartão mas não o botão «Novo cartão» nem as ações', async ({ page }) => {
    // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão só de leitura');
    await page.route('**/api/v1/auth/me', async (route) => {
      const response = await route.fetch();
      const me = await response.json();
      await route.fulfill({ response, json: { ...me, readOnly: true } });
    });
    // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
    await page.goto('/');
    await goToScreen(page, 'Cartões alimentação');
    await expect(page.getByRole('heading', { level: 1, name: 'Cartões alimentação' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo cartão', exact: true })).toHaveCount(0);
    await cardButton(page, 'Cartão só de leitura').click();
    const region = page.getByRole('region', { name: 'Detalhe de Cartão só de leitura' });
    await expect(region).toBeVisible();
    await expect(region.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
    await expect(region.getByRole('button', { name: 'Arquivar', exact: true })).toHaveCount(0);
    await expect(region.getByRole('button', { name: 'Registar carregamento', exact: true })).toHaveCount(0);
  });
});

// Regression: confirming «Registar mesmo assim» must register the purchase. The confirmation
// dialog used to sit inside the purchase form, so the purchase was never sent.
test('confirmar a compra acima do saldo regista-a e o saldo fica negativo', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const created = await page.request.post('/api/v1/benefit-cards', {
    data: { name: 'Cartão a ficar negativo', currency: 'EUR', country: 'PT', openingBalance: '10.00', openingBalanceDate: new Date().toISOString().slice(0, 10) },
  });
  expect(created.ok()).toBeTruthy();
  const categories = (await (await page.request.get('/api/v1/categories/flat')).json()) as { id: string; name: string }[];
  const categoryId = categories.find((c) => c.name === 'Supermercado')?.id;
  expect(categoryId).toBeTruthy();

  await goToScreen(page, 'Cartões alimentação');
  await page.getByRole('button', { name: /Cartão a ficar negativo/ }).first().click();
  await expect(page.getByRole('region', { name: 'Detalhe de Cartão a ficar negativo' })).toBeVisible();
  await page.getByRole('button', { name: 'Registar compra', exact: true }).click();
  await page.getByLabel('Total da compra (EUR)', { exact: true }).fill('25,00');
  await page.getByLabel('Descrição', { exact: true }).fill('Compra confirmada');
  await page.getByLabel('Categoria', { exact: true }).selectOption(categoryId!);
  await page.getByRole('button', { name: 'Registar compra', exact: true }).last().click();
  await expect(page.getByRole('dialog').getByText('Esta compra deixa o saldo negativo', { exact: true })).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/benefit-cards\/[^/]+\/purchases$/.test(r.url()) && r.request().method() === 'POST' && r.ok()),
    page.getByRole('dialog').getByRole('button', { name: 'Registar mesmo assim', exact: true }).click(),
  ]);
  await expect(page.getByRole('row').filter({ hasText: 'Compra confirmada' }).first()).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Cartão a ficar negativo' }).first()).toContainText(/-15,00/);
});
