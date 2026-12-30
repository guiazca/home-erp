import { expect, type Page } from '@playwright/test';

// Shared entry flows for the screen tests: create the first account and log in,
// both through the app's own screens. Synthetic data only. Each spec keeps its own
// account constant and decides what to assert after the flow.

export type Credentials = {
  email: string;
  password: string;
};

export type Account = Credentials & {
  name: string;
  household?: string;
};

/**
 * Creates the first user and household through the registration screen.
 * Resolves once the API has answered: navigating earlier cancels the request.
 */
export async function registerAccount(page: Page, account: Account): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await expect(page.getByText('Criar a sua casa', { exact: true })).toBeVisible();
  await page.getByLabel('O seu nome').fill(account.name);
  if (account.household !== undefined) {
    await page.getByLabel('Nome da casa (opcional)').fill(account.household);
  }
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Palavra-passe').fill(account.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/register') && r.ok()),
    page.getByRole('button', { name: 'Criar conta', exact: true }).click(),
  ]);
}

/**
 * Logs in through the entry screen. Resolves once the API has accepted the credentials.
 */
export async function loginAs(page: Page, credentials: Credentials): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Palavra-passe').fill(credentials.password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.ok()),
    page.getByRole('button', { name: 'Entrar', exact: true }).click(),
  ]);
}

/**
 * Ends the session from the shell and resolves once the entry screen is back.
 */
export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Terminar sessão', exact: true }).click();
  await expect(page.getByText('Entrar na sua casa', { exact: true })).toBeVisible();
}

/**
 * Logs in and opens an address. The app loads its home screen on its own after the login, so the
 * address is only opened once that screen is there: opening it earlier is cancelled by that load.
 */
export async function loginAndOpen(page: Page, credentials: Credentials, path: string): Promise<void> {
  await loginAs(page, credentials);
  await expect(page.getByRole('heading', { level: 1, name: 'Módulos', exact: true })).toBeVisible();
  if (path !== '/') await page.goto(path);
}
