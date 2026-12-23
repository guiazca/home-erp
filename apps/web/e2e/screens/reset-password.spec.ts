import type { Browser, Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { viewerPage, type ViewerAccount } from './viewer.helper';

// Screen test: password recovery, end to end (ResetPasswordPage, AccessSection on /familia).
// The administrator creates a recovery link for a member in the Família screen; the member opens
// it in a new browser session, sets a new password and logs in with it. No API is stubbed.
// Starts from an empty development database. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ADMIN = {
  name: 'Administrador de recuperação',
  household: 'Agregado de recuperação sintético',
  email: 'recuperacao.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const MEMBER: ViewerAccount = {
  email: 'recuperacao.pessoa@example.com',
  password: 'palavra-passe-antiga-fake-123',
  displayName: 'Pessoa de recuperação',
};

const NEW_PASSWORD = 'nova-palavra-passe-fake-456';

let adminRegistered = false;
let recoveryLink = '';

test.beforeAll(() => {
  resetDevelopmentDatabase();
  adminRegistered = false;
  recoveryLink = '';
});

/** Registers the administrator once per file, then logs in on later tests. */
async function adminPage(page: Page) {
  if (adminRegistered) {
    await loginAs(page, ADMIN);
  } else {
    await registerAccount(page, ADMIN);
    adminRegistered = true;
  }
}

/** Opens the recovery link in a session of its own, as the member would. */
async function openLinkInNewSession(browser: Browser, link: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Escolha a nova palavra-passe' })).toBeVisible();
  return page;
}

test('o administrador cria a ligação, a pessoa define a palavra-passe e entra com ela', async ({ page, browser }) => {
  await adminPage(page);
  // The member has an account before the reset, in a session that must end with it.
  const memberSession = await viewerPage(page, browser, MEMBER);
  await expect(memberSession.getByLabel('Email')).toHaveCount(0);

  await goToScreen(page, 'Família');
  await page.getByRole('button', { name: `Recuperar a palavra-passe de ${MEMBER.displayName}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: `Criar uma ligação de recuperação para ${MEMBER.displayName}?` })).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/members\/[^/]+\/password-reset$/.test(r.url()) && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar ligação', exact: true }).click(),
  ]);

  const linkField = page.getByLabel('Ligação de recuperação', { exact: true });
  await expect(linkField).toBeVisible();
  recoveryLink = await linkField.inputValue();
  expect(recoveryLink).toMatch(/\/#recuperar=[A-Za-z0-9_-]{20,100}$/);

  const member = await openLinkInNewSession(browser, recoveryLink);
  await member.getByLabel('Nova palavra-passe', { exact: true }).fill(NEW_PASSWORD);
  await member.getByLabel('Repetir a nova', { exact: true }).fill('outra-palavra-passe-789');
  await member.getByRole('button', { name: 'Definir palavra-passe', exact: true }).click();
  await expect(member.getByText('As duas palavras-passe não são iguais.', { exact: true })).toBeVisible();

  await member.getByLabel('Repetir a nova', { exact: true }).fill(NEW_PASSWORD);
  await Promise.all([
    member.waitForResponse((r) => r.url().endsWith('/api/v1/auth/password-reset') && r.ok()),
    member.getByRole('button', { name: 'Definir palavra-passe', exact: true }).click(),
  ]);
  await expect(member.getByText('Palavra-passe definida. Todas as sessões anteriores terminaram.', { exact: true })).toBeVisible();
  // The link is spent: it leaves the address bar.
  await expect(member).not.toHaveURL(/recuperar=/);

  // The session the member had before the reset is gone.
  await memberSession.reload();
  await expect(memberSession.getByText('Entrar na sua casa', { exact: true })).toBeVisible();

  // The old password no longer works; the new one does.
  await member.getByRole('link', { name: 'Entrar', exact: true }).click();
  await member.getByLabel('Email').fill(MEMBER.email);
  await member.getByLabel('Palavra-passe').fill(MEMBER.password);
  await member.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(member.getByRole('alert').filter({ hasText: 'Credenciais inválidas.' })).toBeVisible();

  await member.getByLabel('Palavra-passe').fill(NEW_PASSWORD);
  await Promise.all([
    member.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    member.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
  await expect(member.getByLabel('Palavra-passe')).toBeHidden();

  await memberSession.context().close();
  await member.context().close();
});

test('a ligação de recuperação serve uma vez: reutilizá-la é recusado', async ({ browser }) => {
  expect(recoveryLink, 'a ligação é criada pelo teste anterior').not.toBe('');
  const again = await openLinkInNewSession(browser, recoveryLink);
  await again.getByLabel('Nova palavra-passe', { exact: true }).fill('terceira-palavra-passe-012');
  await again.getByLabel('Repetir a nova', { exact: true }).fill('terceira-palavra-passe-012');
  await again.getByRole('button', { name: 'Definir palavra-passe', exact: true }).click();
  await expect(
    again.getByRole('alert').filter({ hasText: 'Ligação de recuperação inválida, já usada ou expirada. Peça uma nova.' }),
  ).toBeVisible();
  await again.context().close();
});
