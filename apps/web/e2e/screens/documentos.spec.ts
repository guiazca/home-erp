import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Documentos por rever (DocumentInboxPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. A document in the inbox comes from the QR or AI intake,
// which this screen does not own, so the inbox response is a synthetic one (page.route).

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'documentos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const SYNTHETIC_DOCUMENT = {
  id: 'doc-sintetico-1',
  documentType: 'FT',
  documentDate: '2026-12-01',
  documentNumber: 'FT 2026/SINTETICO-1',
  issuerNif: '999999990',
  grossTotal: '12.50',
  warnings: [],
  createdAt: '2026-12-01T10:00:00.000Z',
};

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

test('sem documentos, a caixa diz que não há nada por rever', async ({ page }) => {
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

  await page.goto('/documentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Documentos por rever' })).toBeVisible();
  await expect(page.getByText('Nenhum documento por rever.', { exact: true })).toBeVisible();
});

test('um documento por rever mostra os dados e só se importa com conta, categoria e moeda', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/documents/inbox**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [SYNTHETIC_DOCUMENT], nextCursor: null }) }),
  );
  await page.goto('/documentos');
  await expect(page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-1' })).toBeVisible();
  await expect(page.getByText(/NIF do emissor 999999990/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Importar como despesa' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Rejeitar' })).toBeVisible();
});

test('rejeitar retira o documento da caixa', async ({ page }) => {
  await login(page);
  let rejected = false;
  await page.route('**/api/v1/documents/inbox**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: rejected ? [] : [SYNTHETIC_DOCUMENT], nextCursor: null }),
    }),
  );
  await page.route('**/api/v1/documents/inbox/doc-sintetico-1/reject', (route) => {
    rejected = true;
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/documentos');
  await expect(page.getByRole('heading', { level: 2, name: 'FT FT 2026/SINTETICO-1' })).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/documents/inbox/doc-sintetico-1/reject') && r.ok()),
    page.getByRole('button', { name: 'Rejeitar' }).click(),
  ]);
  await expect(page.getByText('Nenhum documento por rever.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar a caixa é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/documents/inbox**', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/documentos');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Nenhum documento por rever.', { exact: true })).toHaveCount(0);
});
