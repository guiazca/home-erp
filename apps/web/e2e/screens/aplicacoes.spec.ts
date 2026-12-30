import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAndOpen, loginAs, registerAccount } from './auth.helper';
import { viewerPage } from './viewer.helper';

// Screen test: the home screen with one square per application (AppsPage, ADR-0060).
// Starts from an empty development database. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de módulos sintético',
  email: 'modulos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};
const VIEWER = {
  email: 'leitor.modulos.teste@example.com',
  password: 'palavra-passe-fake-leitor-123',
  displayName: 'Leitor sintético',
};
const APPS = [
  { name: 'Seguidor de preços', path: '/acompanhamento-precos', title: 'Seguidor de preços' },
  { name: 'Central de e-mails', path: '/correio', title: 'Central de e-mails' },
  { name: 'Descarregador de vídeos', path: '/videos', title: 'Descarregador de vídeos' },
  { name: 'Monitor de jogos', path: '/jogos-gratis', title: 'Jogos grátis' },
];

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o administrador instala cada módulo novo e entra nele pelo ecrã inicial', async ({ page }) => {
  await registerAccount(page, OWNER);
  for (const app of APPS) {
    await page.goto('/');
    const tile = page.locator('.app-grid').getByRole('link', { name: app.name, exact: true });
    const card = page.locator('.app-manage li').filter({ has: page.getByRole('heading', { name: app.name, exact: true }) });
    await page.getByText('Gerir módulos', { exact: true }).click();
    await expect(card).toBeVisible();
    if ((await tile.count()) === 0) await card.getByRole('button', { name: /^(Instalar|Ativar)$/ }).click();
    await expect(card.getByText('Ativo', { exact: true })).toBeVisible();

    await tile.click();
    await expect(page).toHaveURL(new RegExp(`${app.path}$`));
    await expect(page.getByRole('heading', { level: 1, name: app.title, exact: true })).toBeVisible();
  }
});

test('desativar pede confirmação, fecha o endereço do módulo, e ativar volta a abri-lo', async ({ page }) => {
  await loginAndOpen(page, OWNER, '/');
  await page.getByText('Gerir módulos', { exact: true }).click();
  const card = page.locator('.app-manage li').filter({ has: page.getByRole('heading', { name: 'Monitor de jogos', exact: true }) });

  await card.getByRole('button', { name: 'Desativar', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(card.getByText('Ativo', { exact: true })).toBeVisible();

  await card.getByRole('button', { name: 'Desativar', exact: true }).click();
  await page.getByRole('dialog', { name: 'Desativar Monitor de jogos?' }).getByRole('button', { name: 'Desativar', exact: true }).click();
  await expect(card.getByText('Desativado', { exact: true })).toBeVisible();
  await expect(page.locator('.app-grid').getByRole('link', { name: 'Monitor de jogos', exact: true })).toHaveCount(0);

  // A typed or saved address does not open it either, and the server refuses its data.
  await page.goto('/jogos-gratis');
  await expect(page.getByRole('heading', { name: 'Monitor de jogos não está ativo', exact: true })).toBeVisible();
  expect((await page.request.get('/api/v1/game-deals/free-offers')).status()).toBe(403);

  await page.goto('/');
  await page.getByText('Gerir módulos', { exact: true }).click();
  await card.getByRole('button', { name: 'Ativar', exact: true }).click();
  await expect(card.getByText('Ativo', { exact: true })).toBeVisible();
  await page.goto('/jogos-gratis');
  await expect(page.getByRole('heading', { level: 1, name: 'Jogos grátis', exact: true })).toBeVisible();
});

test('quem não administra a instalação vê os módulos, sem os poder gerir', async ({ page, browser }) => {
  await loginAs(page, OWNER);
  const viewer = await viewerPage(page, browser, VIEWER);
  await expect(viewer.locator('.app-grid').getByRole('link', { name: 'Central de e-mails', exact: true })).toBeVisible();
  await expect(viewer.getByText('Gerir módulos', { exact: true })).toHaveCount(0);
  expect((await viewer.request.post('/api/v1/apps/mail/deactivate', { data: {} })).status()).toBe(403);
});
