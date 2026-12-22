import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs } from './auth.helper';

// Screen test: Backup e restauração (BackupPage).
// Presentation and states only. The restore itself is NOT exercised here: it is
// destructive, and the owner asked for the screen test to stop at what the screen shows.
// Starts from an empty development database; the first user is the instance administrator.
// Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'backup.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o administrador vê o ecrã de backup com o aviso e a ação de backup', async ({ page }) => {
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

  await page.goto('/configuracoes/backup');
  await expect(page.getByRole('heading', { level: 1, name: /Backup e restauração/ })).toBeVisible();
  // The page has two honest states: the service is configured (the warning and the backup action),
  // or it is not configured in this environment (a message that says so). Both are the screen working.
  const warning = page.getByText('Um backup no mesmo servidor não chega.', { exact: false });
  const notConfigured = page.getByText('O serviço de backup não está configurado neste ambiente.', { exact: false });
  await expect(warning.or(notConfigured)).toBeVisible();
  if (await warning.isVisible()) {
    await expect(page.getByRole('heading', { level: 2, name: 'Backup agora' })).toBeVisible();
  }
});

test('uma falha do serviço de backup é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/backup/status', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/configuracoes/backup');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Backup agora' })).toHaveCount(0);
});

test('quem não é administrador da instância vê a mensagem de acesso', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/backup/status', (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Proibido', status: 403, detail: 'Sem permissão.' }),
    }),
  );
  await page.goto('/configuracoes/backup');
  await expect(
    page.getByText('Apenas o administrador da instância (o primeiro utilizador registado) pode gerir os backups.', { exact: true }),
  ).toBeVisible();
});
