import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAndOpen, loginAs, registerAccount } from './auth.helper';
import { HOUSEHOLD, seedSql } from './seed-sql.helper';
import { viewerPage } from './viewer.helper';

// Screen test: Descarregador de vídeos (VideoDownloadsPage). The download worker is off in the
// development server, so no site is contacted: the requests are written as the worker leaves them.
// Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de vídeos sintético',
  email: 'videos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};
const VIEWER = {
  email: 'leitor.videos.teste@example.com',
  password: 'palavra-passe-fake-leitor-123',
  displayName: 'Leitor sintético',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('diz que os descarregamentos estão desligados e mostra o estado de cada pedido', async ({ page }) => {
  await registerAccount(page, OWNER);
  expect((await page.request.post('/api/v1/apps/video-downloads/install', { data: {} })).ok()).toBeTruthy();
  seedSql(`
    INSERT INTO video_downloads.download_jobs (id, "householdId", "sourceUrl", "formatId", title, state, "failureReason", "updatedAt")
    SELECT gen_random_uuid(), ${HOUSEHOLD}, 'https://www.youtube.com/watch?v=' || id, format, title, state::video_downloads.download_job_state, reason, now()
    FROM (VALUES
      ('sintetico001', 'best', 'Vídeo falhado sintético', 'FAILED', 'source-unavailable'),
      ('sintetico002', 'audio', 'Vídeo cancelado sintético', 'CANCELLED', NULL)
    ) AS job (id, format, title, state, reason);
  `);

  await page.goto('/videos');
  await expect(page.getByText(/^Os descarregamentos estão desligados neste servidor/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedir descarregamento' })).toHaveCount(0);
  const failed = page.getByRole('row').filter({ hasText: 'Vídeo falhado sintético' });
  await expect(failed).toContainText('Falhou');
  await expect(failed).toContainText('O vídeo foi removido, é privado ou pede início de sessão.');
  await expect(page.getByRole('row').filter({ hasText: 'Vídeo cancelado sintético' })).toContainText('Só áudio');
});

test('um leitor da casa vê os pedidos, sem os poder alterar', async ({ page, browser }) => {
  await loginAs(page, OWNER);
  const viewer = await viewerPage(page, browser, VIEWER);
  await viewer.goto('/videos');
  await expect(viewer.getByRole('row').filter({ hasText: 'Vídeo falhado sintético' })).toBeVisible();
  await expect(viewer.getByRole('button', { name: /^(Repetir|Remover)/ })).toHaveCount(0);
});

test('remover pede confirmação e apaga só o pedido escolhido', async ({ page }) => {
  await loginAndOpen(page, OWNER, '/videos');
  const remove = page.getByRole('button', { name: 'Remover Vídeo falhado sintético', exact: true });
  await remove.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(remove).toBeVisible();

  await remove.click();
  await page
    .getByRole('dialog', { name: 'Remover Vídeo falhado sintético?' })
    .getByRole('button', { name: 'Remover', exact: true })
    .click();
  await expect(remove).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'Vídeo cancelado sintético' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Vídeo falhado sintético' })).toHaveCount(0);
});
