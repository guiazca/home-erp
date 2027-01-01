import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Garantias (WarrantiesPage). Starts from an empty development database.
// Synthetic data only: every product, brand and store name is a test value.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'garantias.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o utilizador regista um produto com garantia, corrige-o, junta a extensão e remove-o', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await goToScreen(page, 'Garantias');
  await expect(page.getByRole('heading', { level: 1, name: 'Garantias' })).toBeVisible();
  await expect(page.getByText('Ainda não há produtos com garantia.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo produto', exact: true }).click();
  await page.getByLabel('Nome do produto', { exact: true }).fill('Produto sintético');
  await page.getByLabel('Marca', { exact: true }).fill('Marca fictícia');
  await page.getByLabel('Fim da garantia', { exact: true }).fill('2029-06-30');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/warranties/products') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);

  const row = page.getByRole('row', { name: /Produto sintético/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Marca fictícia');
  await expect(row).toContainText('Em vigor');

  await page.getByLabel('Pesquisar por nome, marca ou loja').fill('inexistente');
  await expect(page.getByText('Nenhum produto corresponde à pesquisa.', { exact: true })).toBeVisible();
  await page.getByLabel('Pesquisar por nome, marca ou loja').fill('');

  // Corrigir a loja e juntar a extensão: a tabela mostra a garantia que termina primeiro e diz que há outra.
  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Loja', { exact: true }).fill('Loja fictícia');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(row).toContainText('Loja fictícia');

  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Fim da garantia', { exact: true }).fill('2031-06-30');
  await page.getByRole('button', { name: 'Adicionar garantia', exact: true }).click();
  await expect(row).toContainText('mais 1 garantia');

  await page.reload();
  await expect(row).toContainText('Loja fictícia');
  await expect(row).toContainText('30/06/2029');
  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  const extension = page.getByRole('table', { name: 'Garantias de Produto sintético' }).getByRole('row', { name: /Estendida/ });
  await expect(extension).toContainText('30/06/2031');

  // Sem a extensão, o produto volta a ter só a primeira garantia.
  await extension.getByRole('button', { name: 'Remover garantia', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remover garantia', exact: true }).click();
  await expect(extension).toHaveCount(0);
  await expect(row).not.toContainText('mais 1 garantia');

  await row.getByRole('button', { name: 'Remover', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(page.getByText('Ainda não há produtos com garantia.', { exact: true })).toBeVisible();
});
