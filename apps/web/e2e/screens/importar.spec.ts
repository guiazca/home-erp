import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';

// Screen test: Importar extrato (ImportPage): file, mapping, preview and confirmation.
// Starts from an empty development database. The first user is created through
// the app's own registration. The CSV is synthetic: the values below are test data,
// never a real bank statement.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'importar.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const SYNTHETIC_CSV = [
  'Data;Descrição;Valor',
  '01/12/2026;Movimento sintético um;-12,50',
  '02/12/2026;Movimento sintético dois;-7,00',
].join('\n');

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('sem conta escolhida, o ficheiro fica desativado', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await page.goto('/importar');
  await expect(page.getByRole('heading', { level: 1, name: 'Importar extrato' })).toBeVisible();
  await expect(page.getByText('Nada é gravado antes de confirmar.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '1. Escolher conta e ficheiro' })).toBeVisible();
  await expect(page.getByLabel('Ficheiro CSV')).toBeDisabled();
  await expect(page.getByText('Até 750 KB. O ficheiro é lido no seu browser antes de ser enviado.')).toBeVisible();
});

test('com conta escolhida, o CSV sintético avança para o passo seguinte', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // A name unique to this test: the account list keeps the accounts of earlier tests.
  const accountName = uniqueAccountName();

  // Create a current account through the API the page itself uses; the session cookie is shared.
  const created = await page.request.post('/api/v1/finance/accounts', {
    data: { name: accountName, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto('/importar');
  await expect(page.getByLabel('Ficheiro CSV')).toBeDisabled();
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: `${accountName} (EUR)` });
  await expect(page.getByLabel('Ficheiro CSV')).toBeEnabled();

  // The file is read in the browser first; the column step shows before anything is sent.
  await page.getByLabel('Ficheiro CSV').setInputFiles({
    name: 'extrato-sintetico.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(SYNTHETIC_CSV, 'utf8'),
  });
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '1. Escolher conta e ficheiro' })).toHaveCount(0);
});

test('uma falha ao enviar o ficheiro é dita na mesma página, sem voltar ao primeiro passo', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // A name unique to this test: the account list keeps the accounts of earlier tests.
  const accountName = uniqueAccountName();
  await page.request.post('/api/v1/finance/accounts', {
    data: { name: accountName, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  await page.route('**/api/v1/finance/imports', (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    });
  });

  await page.goto('/importar');
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: `${accountName} (EUR)` });
  await page.getByLabel('Ficheiro CSV').setInputFiles({
    name: 'extrato-sintetico.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(SYNTHETIC_CSV, 'utf8'),
  });
  // The upload is sent only from the column step, by this button.
  await page.getByRole('button', { name: 'Analisar ficheiro', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Falha fictícia do servidor.' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
});

/** A current-account name unique to one test, so the account list never has two with the same name. */
function uniqueAccountName(): string {
  return `Conta corrente ${Date.now()}-${Math.random().toString(36).slice(2, 6)} sintética`;
}

async function uploadSyntheticCsv(page: Page, accountName: string) {
  await page.goto('/importar');
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: `${accountName} (EUR)` });
  await page.getByLabel('Ficheiro CSV').setInputFiles({
    name: 'extrato-sintetico.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(SYNTHETIC_CSV, 'utf8'),
  });
  // The column step shows before anything is sent: the upload only happens from «Analisar ficheiro».
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
}

test('um CSV sem layout reconhecido pede o mapeamento das colunas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // A name unique to this test: the account list keeps the accounts of earlier tests.
  const accountName = uniqueAccountName();
  await page.request.post('/api/v1/finance/accounts', {
    data: { name: accountName, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  await uploadSyntheticCsv(page, accountName);

  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
  await expect(page.getByText('extrato-sintetico.csv', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Data', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Descrição', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analisar ficheiro', exact: true })).toBeVisible();
});

test('o mapeamento leva à pré-visualização e Recomeçar volta ao primeiro passo', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // A name unique to this test: the account list keeps the accounts of earlier tests.
  const accountName = uniqueAccountName();
  await page.request.post('/api/v1/finance/accounts', {
    data: { name: accountName, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  await uploadSyntheticCsv(page, accountName);
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
  // The CSV has no debit/credit split: map the amount column in the single-column mode.
  await page.getByLabel('Uma coluna com sinal', { exact: true }).check();
  await page.getByLabel('Valor', { exact: true }).selectOption({ label: 'Valor' });

  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/imports') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Analisar ficheiro', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: '3. Rever antes de gravar' })).toBeVisible();

  await page.getByRole('button', { name: 'Recomeçar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: '1. Escolher conta e ficheiro' })).toBeVisible();
});

// Synthetic OFX statement in euros: invented payees, amounts and ids. Not a real bank export.
const SYNTHETIC_OFX = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  'SECURITY:NONE',
  'ENCODING:USASCII',
  'CHARSET:1252',
  'COMPRESSION:NONE',
  'OLDFILEUID:NONE',
  'NEWFILEUID:NONE',
  '',
  '<OFX>',
  '<BANKMSGSRSV1><STMTTRNRS><STMTRS>',
  '<CURDEF>EUR',
  '<BANKACCTFROM><BANKID>000<ACCTID>FICT-0001<ACCTTYPE>CHECKING</BANKACCTFROM>',
  '<BANKTRANLIST>',
  '<DTSTART>20261201<DTEND>20261231',
  '<STMTTRN>',
  '<TRNTYPE>DEBIT',
  '<DTPOSTED>20261205120000[-0:GMT]',
  '<TRNAMT>-18.40',
  '<FITID>FIT-OFX-1',
  '<NAME>Loja OFX sintetica',
  '<MEMO>Compra OFX sintetica',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>CREDIT',
  '<DTPOSTED>20261210',
  '<TRNAMT>250.00',
  '<FITID>FIT-OFX-2',
  '<MEMO>Transferencia OFX sintetica',
  '</STMTTRN>',
  '</BANKTRANLIST>',
  '</STMTRS></STMTTRNRS></BANKMSGSRSV1>',
  '</OFX>',
  '',
].join('\r\n');

/** Opens the import with the synthetic OFX in the account, lines analysed and both selected with categories. */
/**
 * The same synthetic statement under another tag: other account, descriptions and transaction ids,
 * so a second import is not read as a repeat of the first one.
 */
function statementFor(tag: string): string {
  return SYNTHETIC_OFX.replaceAll('OFX sintetica', `OFX ${tag}sintetica`).replaceAll('FIT-OFX-', `FIT-${tag.toUpperCase()}-`);
}

async function prepareOfxImport(page: Page, tag = ''): Promise<void> {
  await loginAs(page, ACCOUNT);
  const created = await page.request.post('/api/v1/finance/accounts', {
    data: { name: `Conta OFX ${tag}sintética`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto('/importar');
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: `Conta OFX ${tag}sintética (EUR)` });
  await page.getByLabel('Ficheiro CSV').setInputFiles({
    name: 'extrato-sintetico.ofx',
    mimeType: 'application/x-ofx',
    buffer: Buffer.from(statementFor(tag), 'latin1'),
  });
  // The format is recognised from the content: no column mapping is asked.
  await expect(page.getByRole('heading', { level: 2, name: /^2\. Extrato reconhecido: / })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Analisar ficheiro', exact: true }).click();
  // The preview lists the two new lines, none selected: nothing is imported until each is chosen.
  await expect(page.getByRole('row').filter({ hasText: `Loja OFX ${tag}sintetica` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Importar 0 lançamentos', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Importar linha 2', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Importar linha 3', exact: true }).check();
  await expect(page.getByRole('status').filter({ hasText: /^2 de 2 linhas selecionadas/ })).toBeVisible();
  // A selected line needs its category: the button stays disabled until both have one.
  await page.getByRole('combobox', { name: 'Categoria da linha 2', exact: true }).selectOption({ label: 'Alimentação / Supermercado' });
  const salary = await page
    .getByRole('combobox', { name: 'Categoria da linha 3', exact: true })
    .locator('option', { hasText: 'Salário' })
    .getAttribute('value');
  expect(salary).toBeTruthy();
  await page.getByRole('combobox', { name: 'Categoria da linha 3', exact: true }).selectOption(salary);
}

test('um extrato OFX é reconhecido, analisado e importado para a conta escolhida', async ({ page }) => {
  await prepareOfxImport(page);
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/imports\/[^/]+\/confirm$/.test(r.url()) && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: /^Importar 2 lançamentos$/ }).click(),
  ]);
  await expect(page.getByText(/Importadas: 2\./)).toBeVisible();

  await page.goto('/transacoes');
  await expect(page.getByRole('row').filter({ hasText: 'Loja OFX sintetica' })).toContainText(/18,40\s*€/);
  await expect(page.getByRole('row').filter({ hasText: 'Transferencia OFX sintetica' })).toContainText(/250,00\s*€/);
});

// A long batch is confirmed in the background (#157): the request answers 202 with the state, and
// the page polls GET .../confirmation, shows the progress and then the result. A real batch takes
// more than the 20 s the server waits, so the two calls are answered here by the test. Only the
// page's handling of that protocol is checked; the server job is covered by the API integration tests.
test('uma confirmação em segundo plano mostra o progresso e o resultado, sem repetir o envio', async ({ page }) => {
  await prepareOfxImport(page, 'segundo plano ');
  const running = (done: number) => ({ state: 'RUNNING', total: 2, done, error: null, result: null });
  let polls = 0;
  const posts: string[] = [];
  await page.route(/\/api\/v1\/finance\/imports\/[^/]+\/confirm$/, (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(route.request().url());
    return route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(running(0)) });
  });
  await page.route(/\/api\/v1\/finance\/imports\/[^/]+\/confirmation$/, (route) => {
    polls += 1;
    const body = polls < 3 ? running(1) : { state: 'DONE', total: 2, done: 2, error: null, result: { imported: 2, skipped: 0 } };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.getByRole('button', { name: /^Importar 2 lançamentos$/ }).click();
  await expect(page.getByRole('button', { name: 'A importar… 1 de 2', exact: true })).toBeVisible();
  await expect(page.getByText(/Importadas: 2\./)).toBeVisible();
  expect(posts).toHaveLength(1);
  await page.unroute(/\/api\/v1\/finance\/imports\/[^/]+\/confirm$/);
  await page.unroute(/\/api\/v1\/finance\/imports\/[^/]+\/confirmation$/);
});

/**
 * A one-font PDF with a text layer, written by hand so the test has no binary fixture. Every
 * line is one text line of the page; the lines must be plain ASCII so the byte offsets hold.
 */
function syntheticStatementPdf(lines: string[]): Buffer {
  const escape = (text: string) => text.replace(/[()\\]/g, '\\$&');
  const content = [
    'BT',
    '/F1 12 Tf',
    '14 TL',
    '50 760 Td',
    ...lines.flatMap((line, index) => (index === 0 ? [`(${escape(line)}) Tj`] : ['T*', `(${escape(line)}) Tj`])),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

test('um extrato PDF com camada de texto é reconhecido e importado para a conta escolhida', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const created = await page.request.post('/api/v1/finance/accounts', {
    data: { name: 'Conta PDF sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto('/importar');
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: 'Conta PDF sintética (EUR)' });
  await page.getByLabel('Ficheiro CSV').setInputFiles({
    name: 'extrato-sintetico.pdf',
    mimeType: 'application/pdf',
    buffer: syntheticStatementPdf(['2026-12-05 Loja PDF sintetica -18.40', '2026-12-10 Transferencia PDF sintetica 250.00']),
  });
  // The text layer is read like an OFX: no column mapping is asked.
  await expect(page.getByRole('heading', { level: 2, name: /^2\. Extrato reconhecido: / })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Analisar ficheiro', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Loja PDF sintetica' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Importar linha 2', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Importar linha 3', exact: true }).check();
  await page.getByRole('combobox', { name: 'Categoria da linha 2', exact: true }).selectOption({ label: 'Alimentação / Supermercado' });
  const salary = await page
    .getByRole('combobox', { name: 'Categoria da linha 3', exact: true })
    .locator('option', { hasText: 'Salário' })
    .getAttribute('value');
  expect(salary).toBeTruthy();
  await page.getByRole('combobox', { name: 'Categoria da linha 3', exact: true }).selectOption(salary);

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/imports\/[^/]+\/confirm$/.test(r.url()) && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: /^Importar 2 lançamentos$/ }).click(),
  ]);
  await expect(page.getByText(/Importadas: 2\./)).toBeVisible();

  await page.goto('/transacoes');
  await expect(page.getByRole('row').filter({ hasText: 'Loja PDF sintetica' })).toContainText(/18,40\s*€/);
  await expect(page.getByRole('row').filter({ hasText: 'Transferencia PDF sintetica' })).toContainText(/250,00\s*€/);
});
