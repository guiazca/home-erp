import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount } from './seed.helper';

// Screen test: aprovar uma nota com produtos com garantia (DocumentInboxPage) e ver os produtos
// na página Garantias. Começa numa base de desenvolvimento vazia; só dados sintéticos.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'garantias.revisao@example.com',
  password: 'palavra-passe-de-teste-123',
};

/** Um QR fiscal inventado, no formato do leitor. */
const QR =
  'A:999999990*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT 2026/SINTETICO-G1*H:SINTETICO-0001*' +
  'I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:kLp0*R:9999';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

async function submitQr(page: Page): Promise<void> {
  const response = await page.request.post('/api/v1/finance/documents/inbox/qr', { data: { raw: QR } });
  expect(response.ok(), `submitQr: ${response.status()} ${await response.text()}`).toBeTruthy();
}

test('aprova uma nota com um produto com garantia e encontra-o na página Garantias', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await createAccount(page, 'Conta do QR');
  await submitQr(page);

  await goToScreen(page, 'Documentos por rever');
  const item = page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-G1' }) });
  await expect(item).toBeVisible();

  await item.getByLabel('Conta ou cartão', { exact: true }).selectOption({ label: 'Conta: Conta do QR' });
  await item.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Alimentação / Supermercado' });

  await item.getByRole('checkbox', { name: 'Esta compra tem produtos com garantia?', exact: true }).check();
  await item.getByRole('button', { name: 'Adicionar produto', exact: true }).click();
  await item.getByLabel('Nome do produto', { exact: true }).fill('Produto sintético');
  await item.getByLabel('Fim da garantia', { exact: true }).fill('2029-06-30');
  await item.getByRole('checkbox', { name: 'Guardar a nota no sistema (opcional)', exact: true }).check();
  await item.getByLabel(/Ficheiro da nota ou recibo/).setInputFiles({
    name: 'nota-ficticia.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% nota fictícia\n%%EOF\n'),
  });

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/finance/documents/inbox/') && r.url().endsWith('/approve') && r.ok()),
    item.getByRole('button', { name: 'Importar como despesa', exact: true }).click(),
  ]);

  await goToScreen(page, 'Garantias');
  const row = page.getByRole('row', { name: /Produto sintético/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Em vigor');
  await expect(row).toContainText('Despesa: ');

  // A nota ficou guardada com o produto e volta com o mesmo nome.
  const [download] = await Promise.all([page.waitForEvent('download'), row.getByRole('link', { name: 'Descarregar' }).click()]);
  expect(readFileSync(await download.path(), 'utf8')).toContain('nota fictícia');
  expect(download.suggestedFilename()).toBe('nota-ficticia.pdf');

  // No telemóvel a tabela passa a lista: nada fica fora do ecrã.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row.getByRole('button', { name: 'Remover', exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
