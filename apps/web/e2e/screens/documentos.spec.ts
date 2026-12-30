import type { Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount } from './seed.helper';

// Screen test: Documentos por rever (DocumentInboxPage, /documentos).
// Documents reach the inbox from the QR intake (POST /documents/inbox/qr). That intake is not on this
// screen, so the starting state is a synthetic QR fiscal sent through the API, as the reader would send
// it. Everything the user does afterwards (look at the item, import it as an expense, reject it) is done
// on the screen. Only the server-error case stubs the response, to force the failure. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'documentos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

/** A synthetic QR fiscal (the reader's format, with invented NIFs and numbers). */
function syntheticQr(documentNumber: string, gross: string): string {
  const tax = (Number(gross) * 0.2).toFixed(2);
  const base = (Number(gross) - Number(tax)).toFixed(2);
  return (
    `A:999999990*B:999999990*C:PT*D:FT*E:N*F:20261201*G:${documentNumber}*H:SINTETICO-0001*` +
    `I1:PT*I7:${base}*I8:${tax}*N:${tax}*O:${gross}*Q:kLp0*R:9999`
  );
}

let accountReady = false;

test.beforeAll(() => {
  resetDevelopmentDatabase();
  accountReady = false;
});

/** Registers the household once per file, then logs in on later tests. */
async function adminPage(page: Page) {
  if (accountReady) {
    await loginAs(page, ACCOUNT);
  } else {
    await registerAccount(page, ACCOUNT);
    accountReady = true;
  }
}

/** Sends a synthetic QR to the inbox through the same API the reader uses. */
async function submitQr(page: Page, documentNumber: string, gross: string): Promise<void> {
  const response = await page.request.post('/api/v1/finance/documents/inbox/qr', { data: { raw: syntheticQr(documentNumber, gross) } });
  expect(response.ok(), `submitQr: ${response.status()} ${await response.text()}`).toBeTruthy();
}

test('sem documentos, a página diz que não há nada por rever', async ({ page }) => {
  await adminPage(page);
  await goToScreen(page, 'Documentos por rever');
  await expect(page.getByRole('heading', { level: 1, name: 'Documentos por rever' })).toBeVisible();
  await expect(page.getByText('Nenhum documento por rever.', { exact: true })).toBeVisible();
});

test('um QR lido aparece na caixa com os dados e só se importa com conta e categoria', async ({ page }) => {
  await adminPage(page);
  await createAccount(page, 'Conta do QR um');
  await submitQr(page, 'FT 2026/SINTETICO-1', '12.50');

  await goToScreen(page, 'Documentos por rever');
  const item = page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-1' }) });
  await expect(item).toBeVisible();
  await expect(item.getByText('NIF do emissor 999999990', { exact: false })).toBeVisible();
  await expect(item.getByText('12,50', { exact: false })).toBeVisible();

  const approve = item.getByRole('button', { name: 'Importar como despesa', exact: true });
  await expect(approve).toBeDisabled();
  await item.getByLabel('Conta ou cartão', { exact: true }).selectOption({ label: 'Conta: Conta do QR um' });
  await expect(approve).toBeDisabled();
  await item.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Alimentação / Supermercado' });
  await expect(approve).toBeEnabled();
  await expect(item.getByRole('button', { name: 'Rejeitar', exact: true })).toBeEnabled();
});

test('importar como despesa tira o documento da caixa e a despesa aparece em Transações', async ({ page }) => {
  await adminPage(page);
  await createAccount(page, 'Conta do QR dois');
  await submitQr(page, 'FT 2026/SINTETICO-2', '12.50');

  await goToScreen(page, 'Documentos por rever');
  const item = page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-2' }) });
  await expect(item).toBeVisible();
  await item.getByLabel('Conta ou cartão', { exact: true }).selectOption({ label: 'Conta: Conta do QR dois' });
  await item.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Alimentação / Supermercado' });
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/documents\/inbox\/[^/]+\/approve$/.test(r.url()) && r.ok()),
    item.getByRole('button', { name: 'Importar como despesa', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-2' })).toHaveCount(0);

  await goToScreen(page, 'Transações');
  // The expense is the document's line: the amount, in the chosen account and category, in one row.
  await expect(
    page.getByRole('row').filter({ hasText: '12,50' }).filter({ hasText: 'Conta do QR dois' }).filter({ hasText: 'Supermercado' }),
  ).toHaveCount(1);
});

test('rejeitar retira o documento da caixa e não cria despesa', async ({ page }) => {
  await adminPage(page);
  await submitQr(page, 'FT 2026/SINTETICO-3', '7.80');

  await goToScreen(page, 'Documentos por rever');
  const item = page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-3' }) });
  await expect(item).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/documents\/inbox\/[^/]+\/reject$/.test(r.url()) && r.ok()),
    item
      .getByRole('button', { name: 'Rejeitar', exact: true })
      .click()
      .then(() => page.getByRole('dialog').getByRole('button', { name: 'Rejeitar documento', exact: true }).click()),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-3' })).toHaveCount(0);

  await goToScreen(page, 'Transações');
  // Positive control: the table is rendered with rows (so the absence below means something).
  await expect(page.getByRole('row').filter({ hasText: '12,50' }).first()).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: '7,80' })).toHaveCount(0);
});

test('uma falha ao carregar a caixa é dita, não mostra «nenhum documento»', async ({ page }) => {
  await adminPage(page);
  // The only stub in this file: it forces the server failure that the screen has to report.
  await page.route('**/api/v1/finance/documents/inbox**', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Documentos por rever');
  await expect(page.getByRole('alert').filter({ hasText: 'Falha fictícia do servidor.' })).toBeVisible();
  await expect(page.getByText('Nenhum documento por rever.', { exact: true })).toHaveCount(0);
});
