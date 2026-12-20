import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Calendário (CalendarPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the titles below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'calendario.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const EVENT = 'Evento sintético';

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

test('o utilizador escreve um evento e vê-o no calendário', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.getByLabel('O seu nome').fill(ACCOUNT.name);
  await page.getByLabel('Nome da casa (opcional)').fill(ACCOUNT.household);
  await page.getByLabel('Email').fill(ACCOUNT.email);
  await page.getByLabel('Palavra-passe').fill(ACCOUNT.password);
  // Wait for the API to answer before leaving the page: navigating earlier cancels the request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta' }).click(),
  ]);

  await page.goto('/calendario');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByText('Nada por resolver.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.getByLabel('Título', { exact: true }).fill(EVENT);
  await page.getByLabel('Data (ou primeira data)').fill(new Date().toISOString().slice(0, 10));
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/calendar/events') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('button', { name: new RegExp(EVENT) }).first()).toBeVisible();
});

test('uma falha ao carregar o calendário é dita, não mostra um ecrã vazio', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/calendar?*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/calendario');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Nada por resolver.', { exact: true })).toHaveCount(0);
});

test('o calendário muda de mês e abre o detalhe do evento', async ({ page }) => {
  await login(page);
  await page.goto('/calendario');
  const monthTitle = page.locator('#month-title');
  const current = await monthTitle.textContent();

  await page.getByRole('button', { name: 'Mês seguinte', exact: true }).click();
  await expect(monthTitle).not.toHaveText(current ?? '');
  await page.getByRole('button', { name: 'Mês anterior', exact: true }).click();
  await expect(monthTitle).toHaveText(current ?? '');

  // The event written by the first case is on today, which is the month shown at load.
  await page.getByRole('button', { name: new RegExp(EVENT) }).first().click();
  await expect(page.getByRole('region', { name: `Detalhe: ${EVENT}` })).toBeVisible();
});
