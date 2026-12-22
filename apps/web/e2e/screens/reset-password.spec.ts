import { expect, test } from './coverage.fixture';

// Screen test: password recovery (ResetPasswordPage), opened from `/#recuperar=<token>`.
// The API is stubbed with page.route: the token is only ever a synthetic string.
// No database is touched, so this test does not reset the development database.

const TOKEN = 'token-sintetico-com-vinte-chars';

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });

async function openReset(page: import('@playwright/test').Page) {
  await page.goto(`/#recuperar=${TOKEN}`);
  await expect(page.getByRole('heading', { name: 'Recuperar a palavra-passe' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Escolha a nova palavra-passe' })).toBeVisible();
}

test('as duas palavras-passe têm de ser iguais', async ({ page }) => {
  let posted = false;
  await page.route('**/api/v1/auth/password-reset', (route) => {
    posted = true;
    return route.fulfill({ status: 204, body: '' });
  });
  await openReset(page);
  await page.getByLabel('Nova palavra-passe', { exact: true }).fill('nova-sintetica-123');
  await page.getByLabel('Repetir a nova', { exact: true }).fill('outra-sintetica-456');
  await page.getByRole('button', { name: 'Definir palavra-passe' }).click();
  await expect(page.getByText('As duas palavras-passe não são iguais.')).toBeVisible();
  expect(posted).toBe(false);
});

test('o servidor recusa a palavra-passe: a mensagem aparece junto ao campo', async ({ page }) => {
  await page.route('**/api/v1/auth/password-reset', (route) =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Dados inválidos.', status: 400, errors: { newPassword: ['Palavra-passe demasiado fraca.'] } }),
    }),
  );
  await openReset(page);
  await page.getByLabel('Nova palavra-passe', { exact: true }).fill('nova-sintetica-123');
  await page.getByLabel('Repetir a nova', { exact: true }).fill('nova-sintetica-123');
  await page.getByRole('button', { name: 'Definir palavra-passe' }).click();
  await expect(page.locator('.field-error', { hasText: 'Palavra-passe demasiado fraca.' })).toBeVisible();
  await expect(page.getByLabel('Nova palavra-passe', { exact: true })).toHaveAttribute('aria-invalid', 'true');
});

test('com sucesso mostra a confirmação e o botão para entrar', async ({ page }) => {
  await page.route('**/api/v1/auth/password-reset', (route) => route.fulfill({ status: 204, body: '' }));
  await openReset(page);
  await page.getByLabel('Nova palavra-passe', { exact: true }).fill('nova-sintetica-123');
  await page.getByLabel('Repetir a nova', { exact: true }).fill('nova-sintetica-123');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/password-reset') && r.ok()),
    page.getByRole('button', { name: 'Definir palavra-passe' }).click(),
  ]);
  await expect(page.getByText('Palavra-passe definida. Todas as sessões anteriores terminaram.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
});
