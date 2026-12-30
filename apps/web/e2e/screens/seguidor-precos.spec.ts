import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount, loginAs } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { seedSql } from './seed-sql.helper';
import { viewerPage } from './viewer.helper';

// Screen test: Seguidor de preços (PriceTrackingPage).
// Starts from an empty development database. The first user is created through the app's own
// registration. Synthetic data only: the names below are test values.
// No store is contacted: the first price of a product is written in the database.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de preços sintético',
  email: 'precos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const VIEWER = {
  email: 'leitor.precos.teste@example.com',
  password: 'palavra-passe-fake-leitor-123',
  displayName: 'Leitor sintético',
};

const EMPTY_STATE = 'Ainda não acompanha nenhum produto.';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o dono abre o Seguidor de preços pelo menu e vê o estado vazio', async ({ page }) => {
  await registerAccount(page, OWNER);
  await goToScreen(page, 'Seguidor de preços');

  await expect(page.getByRole('heading', { level: 1, name: 'Seguidor de preços' })).toBeVisible();
  await expect(page.getByText(EMPTY_STATE, { exact: true })).toBeVisible();
});

test('um leitor da casa abre o ecrã em modo de leitura', async ({ page, browser }) => {
  await loginAs(page, OWNER);
  const viewer = await viewerPage(page, browser, VIEWER);

  await goToScreen(viewer, 'Seguidor de preços');
  await expect(viewer.getByRole('heading', { level: 1, name: 'Seguidor de preços' })).toBeVisible();
  await expect(viewer.getByText(EMPTY_STATE, { exact: true })).toBeVisible();
});

test('o dono acompanha um produto, define o preço-alvo, pausa e remove', async ({ page }) => {
  await loginAs(page, OWNER);
  await goToScreen(page, 'Seguidor de preços');
  await page.getByLabel('Endereço da página do produto').fill('https://loja.example.test/teclado');
  await page.getByRole('button', { name: 'Acompanhar produto', exact: true }).click();
  await expect(page.getByText('Produto adicionado. O preço é lido dentro de alguns minutos.', { exact: true })).toBeVisible();

  // The first read, which needs a real store, is written as the reader leaves it.
  seedSql(`
    UPDATE price_tracking.items SET name = 'Teclado sintético', currency = 'EUR', "lastPrice" = 59.90, "lastCheckedAt" = now(), availability = 'IN_STOCK';
    INSERT INTO price_tracking.observations (id, "householdId", "itemId", price, currency, availability, "checkedAt")
    SELECT gen_random_uuid(), "householdId", id, 59.90, 'EUR', 'IN_STOCK', now() FROM price_tracking.items;
  `);
  await page.reload();
  const row = page.getByRole('row').filter({ hasText: 'Teclado sintético' });
  await expect(row).toContainText(/59,90\s*€/);

  await row.getByRole('button', { name: 'Definir preço-alvo de Teclado sintético', exact: true }).click();
  await page.getByLabel('Preço-alvo de Teclado sintético').fill('45,50');
  await page.getByRole('button', { name: 'Guardar preço-alvo', exact: true }).click();
  await expect(row).toContainText(/45,50\s*€/);

  await row.getByRole('button', { name: 'Pausar Teclado sintético', exact: true }).click();
  await expect(row).toContainText('Em pausa');
  await page.reload();
  await expect(row).toContainText('Em pausa');
  await expect(row).toContainText(/45,50\s*€/);

  await row.getByRole('button', { name: 'Remover Teclado sintético', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(page.getByText(EMPTY_STATE, { exact: true })).toBeVisible();
});
