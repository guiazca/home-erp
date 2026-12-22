import { expect, test, type Page } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';

// Screen test: Família (FamilyPage, /familia).
// Starts from an empty development database. The first user is created through
// the app's own registration and is the instance administrator. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'familia.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const NEW_PERSON = 'Pessoa sintética';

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

test('o administrador vê as pessoas, cria uma nova e vê os convites vazios', async ({ page }) => {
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

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/people') && r.ok()), page.goto('/familia')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Família' })).toBeVisible();
  const people = page.getByRole('table', { name: 'Pessoas do agregado' });
  // The name cell also holds the «Eu» badge; the actions cell starts with «Editar», so anchor the start.
  await expect(people.getByRole('cell', { name: new RegExp(`^${ACCOUNT.name}`) })).toBeVisible();
  await expect(people.getByText('Eu', { exact: true })).toBeVisible();
  await expect(people.getByText('Com acesso', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Nova pessoa', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(NEW_PERSON);
  await page.getByLabel('Relação (opcional)').fill('Familiar sintético');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/people') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(people.getByRole('cell', { name: new RegExp(`^${NEW_PERSON}`) })).toBeVisible();
  await expect(people.getByText('Sem acesso', { exact: true })).toBeVisible();

  await expect(page.getByRole('heading', { level: 2, name: 'Convites' })).toBeVisible();
  await expect(page.getByText('Ainda não há convites.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar as pessoas é dita, não mostra uma tabela vazia', async ({ page }) => {
  await login(page);
  await page.route('**/api/v1/people*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/familia');
  await expect(page.getByRole('alert').first()).toContainText('Falha fictícia do servidor.');
  await expect(page.getByRole('table', { name: 'Pessoas do agregado' })).toHaveCount(0);
});
