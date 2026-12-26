import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { findCategoryId, recordExpense } from './seed.helper';

// Screen test: Cartões de crédito (CardsPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names and amounts below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
// Order dependency (documented): Later tests use the card and purchases of earlier ones (CARD, created at the top): run the whole file, not one test with --grep.
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'cartoes.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const CARD = 'Cartão sintético';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** The section of one card: each card is its own section with its name as heading. */
function cardSection(page: Page, name: string) {
  return page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: new RegExp(name) }) });
}

/** Opens «Novo cartão» and fills the form; the caller decides what to submit. */
async function openNewCardForm(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Novo cartão', exact: true }).click();
  await expect(page.getByLabel('Dia de fecho')).toBeVisible();
}

test('sem cartões, a lista diz isso; o utilizador cria um cartão com limite e vê-o', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Cartões de crédito');
  await expect(page.getByRole('heading', { level: 1, name: 'Cartões' })).toBeVisible();
  await expect(page.getByText('Ainda não há cartões.', { exact: true })).toBeVisible();
  await expect(page.getByText('Crie um para registar compras e acompanhar faturas.', { exact: true })).toBeVisible();

  await openNewCardForm(page);
  await page.getByLabel('Nome', { exact: true }).fill(CARD);
  await page.getByLabel('Limite', { exact: true }).fill('1000,00');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/cards') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar cartão', exact: true }).click(),
  ]);

  // The form closes; the card shows its closing and due days with the defaults 25 and 8.
  await expect(page.getByLabel('Dia de fecho')).toHaveCount(0);
  await expect(page.getByText('Ainda não há cartões.', { exact: true })).toHaveCount(0);
  const section = cardSection(page, CARD);
  await expect(section.getByText('Fecha dia 25 · vence dia 8 · EUR', { exact: true })).toBeVisible();
  await expect(section.locator('.stat__label', { hasText: 'Dívida total' })).toBeVisible();
  await expect(section.locator('.stat__value').first()).toContainText(/0,00\s*€/);
  await expect(section.locator('.stat__label', { hasText: 'Limite' })).toBeVisible();
  await expect(section.locator('.stat__value').nth(1)).toContainText(/1[\s\u00a0\u202f]000,00\s*€/);
  await expect(section.locator('.stat__label', { hasText: 'Disponível' })).toBeVisible();
  await expect(section.locator('.stat__value').nth(2)).toContainText(/1[\s\u00a0\u202f]000,00\s*€/);
});

test('uma compra no cartão aumenta a dívida e aparece nas faturas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const groceries = await findCategoryId(page, 'Supermercado');
  const cards = await page.request.get('/api/v1/finance/cards');
  const [card] = (await cards.json()) as { id: string }[];
  expect(card).toBeDefined();
  await recordExpense(page, { cardId: card!.id, categoryId: groceries, amount: '50.00', description: 'Compra sintética no cartão' });

  await goToScreen(page, 'Cartões de crédito');
  const section = cardSection(page, CARD);
  await expect(section.locator('.stat__value').first()).toContainText(/50,00\s*€/);

  await section.getByRole('button', { name: 'Ver faturas', exact: true }).click();
  await expect(section.getByRole('button', { name: 'Fechar faturas', exact: true })).toBeVisible();
  // The purchase is in an invoice: the list is no longer the empty state.
  await expect(section.getByText('Sem faturas. Registe uma compra neste cartão.', { exact: true })).toHaveCount(0);
});

test('o formulário recusa um dia de fecho fora de 1 a 31 e não cria o cartão', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Cartões de crédito');
  await openNewCardForm(page);

  await page.getByLabel('Nome', { exact: true }).fill('Cartão com dia inválido');
  await page.getByLabel('Dia de fecho').fill('40');
  await page.getByRole('button', { name: 'Criar cartão', exact: true }).click();

  await expect(page.getByLabel('Dia de fecho')).toBeVisible();
  await expect(page.getByLabel('Dia de fecho')).toHaveJSProperty('validity.rangeOverflow', true);
  await expect(page.getByRole('heading', { level: 2, name: /Cartão com dia inválido/ })).toHaveCount(0);
});

test('sair do formulário com alterações pede confirmação; «Voltar» mantém o que foi escrito', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Cartões de crédito');
  await openNewCardForm(page);
  await page.getByLabel('Nome', { exact: true }).fill('Rascunho de cartão');

  await goToScreen(page, 'Dashboard');
  const dialog = page.getByRole('dialog', { name: 'Sair sem guardar?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Nome', { exact: true })).toHaveValue('Rascunho de cartão');
});

test('arquivar um cartão pede confirmação e reativá-lo volta a pô-lo ativo', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Cartões de crédito');
  const section = cardSection(page, CARD);

  await section.getByRole('button', { name: 'Arquivar', exact: true }).click();
  const archive = page.getByRole('dialog', { name: `Arquivar o cartão "${CARD}"?` });
  await expect(archive).toBeVisible();
  await expect(archive).toContainText('Deixa de aceitar novas compras.');
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/cards\/[^/]+\/archive$/.test(r.url()) && r.ok()),
    archive.getByRole('button', { name: 'Arquivar', exact: true }).click(),
  ]);
  await expect(section.getByText('Arquivado', { exact: true })).toBeVisible();
  // The debt stays payable while the card is archived.
  await expect(section.getByRole('button', { name: 'Pagar cartão', exact: true })).toBeVisible();

  await section.getByRole('button', { name: 'Reativar', exact: true }).click();
  const reactivate = page.getByRole('dialog', { name: `Reativar o cartão "${CARD}"?` });
  await expect(reactivate).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/cards\/[^/]+\/reactivate$/.test(r.url()) && r.ok()),
    reactivate.getByRole('button', { name: 'Reativar', exact: true }).click(),
  ]);
  await expect(section.getByText('Arquivado', { exact: true })).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();
});

test('quem só pode ler não vê ações de criar, pagar nem arquivar', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Cartões de crédito');
  await expect(page.getByRole('heading', { level: 1, name: 'Cartões' })).toBeVisible();
  await expect(cardSection(page, CARD)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo cartão', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pagar cartão', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Registar devolução', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Arquivar', exact: true })).toHaveCount(0);
});

test('uma falha ao carregar os cartões é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/cards', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/cartoes');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Ainda não há cartões.', { exact: true })).toHaveCount(0);
});
