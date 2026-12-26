import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { findCategoryId } from './seed.helper';

// Screen test: Cartões alimentação (BenefitCardsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the card name is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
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
async function seedCard(page: Page, name: string, openingBalance = '0.00'): Promise<string> {
  const response = await page.request.post('/api/v1/finance/benefit-cards', {
    data: { name, currency: 'EUR', country: 'PT', openingBalance, openingBalanceDate: new Date().toISOString().slice(0, 10) },
  });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { id: string }).id;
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
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/benefit-cards') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar cartão', exact: true }).click(),
  ]);
  await expect(page.getByRole('button', { name: new RegExp(CARD) }).first()).toBeVisible();
  await expect(page.getByText('Ainda não há cartões alimentação.', { exact: true })).toHaveCount(0);
});

test('uma falha ao carregar os cartões é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/benefit-cards*', (route) =>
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
      page.waitForResponse(
        (r) => /\/api\/v1\/finance\/benefit-cards\/[^/]+\/top-?ups?$/.test(r.url()) && r.request().method() === 'POST' && r.ok(),
      ),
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
  const created = await page.request.post('/api/v1/finance/benefit-cards', {
    data: {
      name: 'Cartão a ficar negativo',
      currency: 'EUR',
      country: 'PT',
      openingBalance: '10.00',
      openingBalanceDate: new Date().toISOString().slice(0, 10),
    },
  });
  expect(created.ok()).toBeTruthy();
  const categories = (await (await page.request.get('/api/v1/finance/categories/flat')).json()) as { id: string; name: string }[];
  const categoryId = categories.find((c) => c.name === 'Supermercado')?.id;
  expect(categoryId).toBeTruthy();

  await goToScreen(page, 'Cartões alimentação');
  await page
    .getByRole('button', { name: /Cartão a ficar negativo/ })
    .first()
    .click();
  await expect(page.getByRole('region', { name: 'Detalhe de Cartão a ficar negativo' })).toBeVisible();
  await page.getByRole('button', { name: 'Registar compra', exact: true }).click();
  await page.getByLabel('Total da compra (EUR)', { exact: true }).fill('25,00');
  await page.getByLabel('Descrição', { exact: true }).fill('Compra confirmada');
  await page.getByLabel('Categoria', { exact: true }).selectOption(categoryId!);
  await page.getByRole('button', { name: 'Registar compra', exact: true }).last().click();
  await expect(page.getByRole('dialog').getByText('Esta compra deixa o saldo negativo', { exact: true })).toBeVisible();

  await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/benefit-cards\/[^/]+\/purchases$/.test(r.url()) && r.request().method() === 'POST' && r.ok(),
    ),
    page.getByRole('dialog').getByRole('button', { name: 'Registar mesmo assim', exact: true }).click(),
  ]);
  await expect(page.getByRole('row').filter({ hasText: 'Compra confirmada' }).first()).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Cartão a ficar negativo' }).first()).toContainText(/-15,00/);
});

test.describe('movimentos de um cartão', () => {
  /** Opens a card from the list, through the screen, and returns its detail region. */
  async function openCard(page: Page, name: string) {
    await cardButton(page, name).click();
    const detail = page.getByRole('region', { name: `Detalhe de ${name}` });
    await expect(detail).toBeVisible();
    return detail;
  }

  test('uma compra desconta o saldo do cartão', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão para compras', '100.00');
    const categoryId = await findCategoryId(page, 'Supermercado');
    await goToScreen(page, 'Cartões alimentação');
    await openCard(page, 'Cartão para compras');

    await page.getByRole('button', { name: 'Registar compra', exact: true }).click();
    await page.getByLabel('Total da compra (EUR)', { exact: true }).fill('30,00');
    await page.getByLabel('Descrição', { exact: true }).fill('Compra sintética');
    await page.getByLabel('Categoria', { exact: true }).selectOption(categoryId);
    await Promise.all([
      page.waitForResponse(
        (r) => /\/api\/v1\/finance\/benefit-cards\/[^/]+\/purchases$/.test(r.url()) && r.request().method() === 'POST' && r.ok(),
      ),
      page.getByRole('button', { name: 'Registar compra', exact: true }).last().click(),
    ]);
    await expect(page.getByRole('row').filter({ hasText: 'Compra sintética' }).first()).toContainText(/30,00/);
    await expect(page.getByRole('row').filter({ hasText: 'Cartão para compras' }).first()).toContainText(/70,00/);
  });

  test('uma compra acima do saldo pede confirmação, e «Voltar» não a regista', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão sem saldo', '10.00');
    const categoryId = await findCategoryId(page, 'Supermercado');
    await goToScreen(page, 'Cartões alimentação');
    await openCard(page, 'Cartão sem saldo');

    await page.getByRole('button', { name: 'Registar compra', exact: true }).click();
    await page.getByLabel('Total da compra (EUR)', { exact: true }).fill('25,00');
    await page.getByLabel('Descrição', { exact: true }).fill('Compra que deixa negativo');
    await page.getByLabel('Categoria', { exact: true }).selectOption(categoryId);
    await page.getByRole('button', { name: 'Registar compra', exact: true }).last().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Esta compra deixa o saldo negativo', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/-15,00/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: 'Compra que deixa negativo' })).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: 'Cartão sem saldo' }).first()).toContainText(/10,00/);
  });

  test('uma compra pode ser estornada; o estorno devolve o saldo ao cartão', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const cardId = await seedCard(page, 'Cartão para estorno', '50.00');
    const categoryId = await findCategoryId(page, 'Supermercado');
    const created = await page.request.post(`/api/v1/finance/benefit-cards/${cardId}/purchases`, {
      data: {
        amount: '20.00',
        date: new Date().toISOString().slice(0, 10),
        description: 'Compra a estornar',
        categoryId,
        idempotencyKey: `estorno-${Date.now()}`,
      },
    });
    expect(created.ok(), `purchase seed: ${created.status()} ${await created.text()}`).toBeTruthy();

    await goToScreen(page, 'Cartões alimentação');
    await openCard(page, 'Cartão para estorno');
    await page.getByRole('button', { name: 'Estornar', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Estorno de «Compra a estornar»', exact: true })).toBeVisible();
    await page.getByLabel('Valor (EUR)', { exact: true }).fill('20,00');
    await Promise.all([
      page.waitForResponse((r) => /\/purchases\/[^/]+\/reversals$/.test(r.url()) && r.request().method() === 'POST' && r.ok()),
      page.getByRole('button', { name: 'Registar estorno', exact: true }).click(),
    ]);
    await expect(page.getByText('Estorno', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Cartão para estorno' }).first()).toContainText(/50,00/);
  });

  test('anular um movimento pede um motivo e deixa-o como anulado no histórico', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    const cardId = await seedCard(page, 'Cartão para anular', '40.00');
    const categoryId = await findCategoryId(page, 'Supermercado');
    const created = await page.request.post(`/api/v1/finance/benefit-cards/${cardId}/purchases`, {
      data: {
        amount: '10.00',
        date: new Date().toISOString().slice(0, 10),
        description: 'Compra por engano',
        categoryId,
        idempotencyKey: `anular-${Date.now()}`,
      },
    });
    expect(created.ok(), `purchase seed: ${created.status()} ${await created.text()}`).toBeTruthy();

    await goToScreen(page, 'Cartões alimentação');
    await openCard(page, 'Cartão para anular');
    await page.getByRole('button', { name: 'Anular', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Anular este movimento?', { exact: true })).toBeVisible();
    await dialog.getByLabel('Motivo', { exact: true }).fill('Registo feito por engano');
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/finance\/transactions\/[^/]+$/.test(r.url()) && r.request().method() === 'DELETE' && r.ok()),
      dialog.getByRole('button', { name: 'Anular movimento', exact: true }).click(),
    ]);
    await expect(page.getByText('Anulado', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Cartão para anular' }).first()).toContainText(/40,00/);
  });

  test('o nome de um cartão muda pelo formulário de edição', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedCard(page, 'Cartão a renomear', '5.00');
    await goToScreen(page, 'Cartões alimentação');
    await openCard(page, 'Cartão a renomear');
    await page.getByRole('button', { name: 'Editar', exact: true }).first().click();
    await page.getByLabel('Nome', { exact: true }).fill('Cartão renomeado');
    await Promise.all([
      page.waitForResponse((r) => /\/api\/v1\/finance\/benefit-cards\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
      page.getByRole('button', { name: 'Guardar', exact: true }).click(),
    ]);
    await expect(page.getByRole('button', { name: /Cartão renomeado/ }).first()).toBeVisible();
  });
});

test('uma saída do banco com o mesmo valor é sugerida como origem de um carregamento; confirmá-la fica registado', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const cardId = await seedCard(page, 'Cartão com origem', '0.00');
  const bank = await page.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta da origem sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(bank.ok()).toBeTruthy();
  const accountId = ((await bank.json()) as { id: string }).id;
  const today = new Date().toISOString().slice(0, 10);
  const topUp = await page.request.post(`/api/v1/finance/benefit-cards/${cardId}/top-ups`, {
    data: {
      amount: '20.00',
      date: today,
      validUntil: `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`,
      idempotencyKey: `origem-${Date.now()}`,
    },
  });
  expect(topUp.ok(), `top-up: ${topUp.status()} ${await topUp.text()}`).toBeTruthy();
  // The source is a bank-side transfer out of an account that is not a benefit card (the matcher's rule).
  const target = await page.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta de destino sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  const targetId = ((await target.json()) as { id: string }).id;
  const transfer = await page.request.post('/api/v1/finance/transactions/transfer', {
    data: {
      idempotencyKey: crypto.randomUUID(),
      fromAccountId: accountId,
      toAccountId: targetId,
      amount: '20.00',
      currency: 'EUR',
      date: today,
      description: 'Transferência para o cartão sintética',
    },
  });
  expect(transfer.ok(), `transfer: ${transfer.status()} ${await transfer.text()}`).toBeTruthy();

  await goToScreen(page, 'Cartões alimentação');
  await cardButton(page, 'Cartão com origem').click();
  const region = page.getByRole('region', { name: 'Detalhe de Cartão com origem' });
  await expect(region.getByRole('heading', { level: 3, name: 'Origem dos carregamentos' })).toBeVisible();
  await expect(
    region.getByText('Saída do banco com o mesmo valor. Confirme se foi a origem deste carregamento.', { exact: true }),
  ).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/top-up-links') && r.request().method() === 'POST' && r.ok()),
    region.getByRole('button', { name: 'Confirmar origem', exact: true }).click(),
  ]);
  await expect(region.getByText('Confirmada', { exact: true })).toBeVisible();
  await expect(region.getByRole('button', { name: 'Confirmar origem', exact: true })).toHaveCount(0);
});
