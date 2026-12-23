import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { viewerPage, type ViewerAccount } from './viewer.helper';

// Screen test: Backup e restauração (BackupPage, /configuracoes/backup).
// The development environment has no backup agent (BACKUP_AGENT_URL and BACKUP_AGENT_TOKEN are not set),
// so the real answer is «not configured»: that is what the first test asserts, exactly.
// The configured screen is shown from a simulated /backup/status answer. Nothing in this file presses
// «Backup agora» or restores: those reach the agent, and are covered by the backup-agent suites in scripts/.
// Starts from an empty development database; the first user is the instance administrator. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'backup.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const VIEWER: ViewerAccount = {
  email: 'backup.leitura@example.com',
  password: 'palavra-passe-leitura-dummy-123',
  displayName: 'Leitor de backup',
};

const NOT_CONFIGURED = 'O serviço de backup não está configurado neste ambiente.';
const FORBIDDEN = 'Apenas o administrador da instância (o primeiro utilizador registado) pode gerir os backups.';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** A /backup/status answer of a configured service with one healthy destination; synthetic values only. */
const CONFIGURED_STATUS = {
  config: {
    destinationId: 'destino-sintetico',
    schedule: { kind: 'daily', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 7 },
    nextRun: null,
  },
  destinations: [{ id: 'destino-sintetico', ok: true, problem: null, freeBytes: 1_000_000, totalBytes: 2_000_000 }],
  running: null,
  maintenance: null,
  timezone: 'Europe/Lisbon',
  appVersion: '0.0.0-sintetico',
};

test('sem agente de backup neste ambiente, o ecrã diz que não está configurado e não oferece backup', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await page.goto('/configuracoes/backup');
  await expect(page.getByRole('heading', { level: 1, name: 'Backup e restauração' })).toBeVisible();
  await expect(page.getByText(NOT_CONFIGURED, { exact: true })).toBeVisible();
  await expect(page.getByText('Um backup no mesmo servidor não chega.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Backup agora' })).toHaveCount(0);
});

test('um membro só de leitura é recusado pelo servidor e vê a mensagem de acesso', async ({ page, browser }) => {
  await loginAs(page, ACCOUNT);
  const member = await viewerPage(page, browser, VIEWER);
  await member.goto('/configuracoes/backup');
  await expect(member.getByText(FORBIDDEN, { exact: true })).toBeVisible();
  await expect(member.getByRole('heading', { level: 2, name: 'Backup agora' })).toHaveCount(0);
  await member.context().close();
});

test('com o serviço configurado, mostra o aviso e a ação de backup (resposta simulada, sem a executar)', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/backup/status', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CONFIGURED_STATUS) }),
  );
  await page.goto('/configuracoes/backup');
  await expect(page.getByText('Um backup no mesmo servidor não chega.', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Backup agora' })).toBeVisible();
  await expect(page.getByText(NOT_CONFIGURED, { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/backup/status');
});

test('uma falha do serviço de backup é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // The only stub here: it forces the server failure that the screen has to report.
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
