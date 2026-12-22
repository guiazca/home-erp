import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Importar extrato (ImportPage), first step only: choose account and file.
// Starts from an empty development database. The first user is created through
// the app's own registration. The CSV is synthetic: the values below are test data,
// never a real bank statement. Later steps (mapping, preview, confirmation) are not covered.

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

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
}

async function registerAccount(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(page.getByText('Criar a sua casa', { exact: true })).toBeVisible();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta' }).click(),
  ]);
}

test('sem conta escolhida, o ficheiro fica desativado', async ({ page }) => {
  await registerAccount(page);

  await page.goto('/importar');
  await expect(page.getByRole('heading', { level: 1, name: 'Importar extrato' })).toBeVisible();
  await expect(page.getByText('Nada é gravado antes de confirmar.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '1. Escolher conta e ficheiro' })).toBeVisible();
  await expect(page.getByLabel('Ficheiro CSV')).toBeDisabled();
  await expect(page.getByText('Até 750 KB. O ficheiro é lido no seu browser antes de ser enviado.')).toBeVisible();
});

test('com conta escolhida, o CSV sintético avança para o passo seguinte', async ({ page }) => {
  await login(page);

  // Create a current account through the API the page itself uses; the session cookie is shared.
  const created = await page.request.post('/api/v1/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto('/importar');
  await expect(page.getByLabel('Ficheiro CSV')).toBeDisabled();
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: 'Conta corrente sintética (EUR)' });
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
  await login(page);
  await page.request.post('/api/v1/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  await page.route('**/api/v1/imports', (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    });
  });

  await page.goto('/importar');
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: 'Conta corrente sintética (EUR)' });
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

async function uploadSyntheticCsv(page: Page) {
  await page.goto('/importar');
  await page.getByLabel('Conta', { exact: true }).selectOption({ label: 'Conta corrente sintética (EUR)' });
  await page.getByLabel('Ficheiro CSV').setInputFiles({
    name: 'extrato-sintetico.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(SYNTHETIC_CSV, 'utf8'),
  });
  // The column step shows before anything is sent: the upload only happens from «Analisar ficheiro».
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
}

test('um CSV sem layout reconhecido pede o mapeamento das colunas', async ({ page }) => {
  await login(page);
  await page.request.post('/api/v1/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  await uploadSyntheticCsv(page);

  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
  await expect(page.getByText('extrato-sintetico.csv', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Data', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Descrição', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analisar ficheiro', exact: true })).toBeVisible();
});

test('o mapeamento leva à pré-visualização e Recomeçar volta ao primeiro passo', async ({ page }) => {
  await login(page);
  await page.request.post('/api/v1/accounts', {
    data: { name: 'Conta corrente sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' },
  });
  await uploadSyntheticCsv(page);
  await expect(page.getByRole('heading', { level: 2, name: '2. Indicar o que é cada coluna' })).toBeVisible();
  // The CSV has no debit/credit split: map the amount column in the single-column mode.
  await page.getByLabel('Uma coluna com sinal', { exact: true }).check();
  await page.getByLabel('Valor', { exact: true }).selectOption({ label: 'Valor' });

  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/imports') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Analisar ficheiro', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: '3. Rever antes de gravar' })).toBeVisible();

  await page.getByRole('button', { name: 'Recomeçar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: '1. Escolher conta e ficheiro' })).toBeVisible();
});
