import { expect, test } from '@playwright/test';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Atenção (InboxPage, /atencao).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'atencao.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('sem itens, a Atenção diz que nada precisa de atenção e tem o botão de verificação', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/inbox') && r.ok()), goToScreen(page, 'Precisa de atenção')]);
  await expect(page.getByRole('heading', { level: 1, name: 'Precisa de atenção' })).toBeVisible();
  await expect(page.getByText('O que o sistema encontrou e ainda não foi resolvido.', { exact: true })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
  await expect(page.getByText('Quando o sistema encontrar uma divergência', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toBeVisible();
});

test('«Verificar agora» corre as verificações e a lista continua vazia se nada for encontrado', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Precisa de atenção');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/inbox/run-checks') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Verificar agora', exact: true }).click(),
  ]);
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
});

test('a verificação que falha não apaga a lista nem mostra sucesso', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/inbox/run-checks', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia na verificação.' }),
    }),
  );
  await goToScreen(page, 'Precisa de atenção');
  await page.getByRole('button', { name: 'Verificar agora', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Precisa de atenção' })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar a fila é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/inbox*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/atencao');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toHaveCount(0);
});

test('uma falha nos prazos a cumprir é dita na secção, sem esconder a fila', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/calendar/alerts*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia nos prazos.' }),
    }),
  );
  await goToScreen(page, 'Precisa de atenção');
  await expect(page.getByText('Não foi possível carregar os prazos a cumprir.', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
});

test('quem só pode ler não vê o botão «Verificar agora»', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Precisa de atenção');
  await expect(page.getByRole('heading', { level: 1, name: 'Precisa de atenção' })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toHaveCount(0);
});

// Not covered here: the item actions («Resolvido», «Adiar 7 dias», «Ignorar», the reason form of a
// discrepancy and «Ver evidência») and the deadline list. They need an inbox item, which only the
// server's checks create from real data; the screen tests cannot seed one through the API yet.
