import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAndOpen, loginAs, registerAccount } from './auth.helper';
import { HOUSEHOLD, seedSql } from './seed-sql.helper';
import { viewerPage } from './viewer.helper';

// Screen test: Central de e-mails (MailAccountsPage). Google is never contacted: the account and the
// message list are written in the database as a finished read leaves them, with no usable token.
// Synthetic senders and addresses only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de correio sintético',
  email: 'correio.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};
const VIEWER = {
  email: 'leitor.correio.teste@example.com',
  password: 'palavra-passe-fake-leitor-123',
  displayName: 'Leitor sintético',
};
const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('sem o Gmail configurado, o ecrã diz isso em vez de oferecer uma ligação que não funciona', async ({ page }) => {
  await registerAccount(page, OWNER);
  expect((await page.request.post('/api/v1/apps/mail/install', { data: {} })).ok()).toBeTruthy();
  await page.goto('/correio');
  await expect(page.getByText(/^A ligação ao Gmail ainda não está configurada nesta instalação/)).toBeVisible();
  await expect(page.getByText('Ainda não ligou nenhuma conta de e-mail.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adicionar conta Gmail' })).toHaveCount(0);
});

test('o resumo conta as mensagens e a pesquisa encontra só o que foi pedido', async ({ page }) => {
  seedSql(`
    INSERT INTO mail."MailAccount" (id, "householdId", "holderPersonId", provider, label, "providerAccountRef", status, "lastSyncedAt", "updatedAt")
    SELECT '${ACCOUNT_ID}', p."householdId", p.id, 'GMAIL', 'Correio sintético', 'caixa@example.test', 'CONNECTED', now(), now()
    FROM core.people p WHERE p."householdId" = ${HOUSEHOLD} LIMIT 1;
    INSERT INTO mail."MailGmailToken" ("accountId", "householdId", "accessCipher", "refreshCipher", "expiresAt", "updatedAt")
    VALUES ('${ACCOUNT_ID}', ${HOUSEHOLD}, 'dummy-access', 'dummy-refresh', now(), now());
    INSERT INTO mail."MailMessageMetadata"
      (id, "householdId", "accountId", "providerMessageId", sender, subject, "receivedAt", "sizeBytes", "hasAttachments", "attachmentBytes", "listUnsubscribe", "listUnsubscribePost")
    SELECT gen_random_uuid(), ${HOUSEHOLD}, '${ACCOUNT_ID}', id, sender, subject, now() - interval '1 day', 1048576, false, 0, unsubscribe, unsubscribe IS NOT NULL
    FROM (VALUES
      ('m1', 'novidades@loja.example.test', 'Promoção sintética um', '<https://loja.example.test/sair>'),
      ('m2', 'novidades@loja.example.test', 'Promoção sintética dois', '<https://loja.example.test/sair>'),
      ('m3', 'ana@example.test', 'Jantar sintético', NULL)
    ) AS message (id, sender, subject, unsubscribe);
  `);

  await loginAndOpen(page, OWNER, '/correio');
  await page.getByRole('button', { name: 'Ver resumo de Correio sintético' }).click();
  const subscriptions = page.getByRole('table', { name: 'Remetentes com subscrição' });
  await expect(subscriptions.getByRole('row').filter({ hasText: 'novidades@loja.example.test' })).toContainText('2');
  await expect(subscriptions.getByText('ana@example.test')).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'Texto a procurar' }).fill('jantar');
  await page.getByRole('button', { name: 'Pesquisar', exact: true }).click();
  await expect(page.getByText('1 resultado', { exact: true })).toBeVisible();
  const results = page.getByRole('table', { name: 'Resultados da pesquisa' });
  await expect(results.getByText('Jantar sintético')).toBeVisible();
  await expect(results.getByText('Promoção sintética um')).toHaveCount(0);
});

test('cancelar uma subscrição mostra o método antes e, desligado no servidor, diz que nada foi enviado', async ({ page }) => {
  await loginAndOpen(page, OWNER, '/correio');
  await page.getByRole('button', { name: 'Ver resumo de Correio sintético' }).click();
  await page.getByLabel('Remetente', { exact: true }).fill('novidades@loja.example.test');
  await page.getByRole('button', { name: 'Pré-visualizar cancelamento', exact: true }).click();
  await expect(page.getByText(/^Método: um clique\. A aplicação faz o pedido de cancelamento a loja\.example\.test/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar cancelamento', exact: true }).click();
  await expect(page.getByText('O cancelamento de subscrições não está ativo nesta instalação. Nada foi enviado.')).toBeVisible();
});

test('bloquear um remetente fica guardado e desbloquear retira-o da lista', async ({ page }) => {
  await loginAndOpen(page, OWNER, '/correio');
  const open = page.getByRole('button', { name: 'Ver resumo de Correio sintético' });
  await open.click();
  await page.getByLabel('Remetente', { exact: true }).fill('novidades@loja.example.test');
  await page.getByRole('button', { name: 'Pré-visualizar cancelamento', exact: true }).click();
  await page.getByRole('button', { name: 'Bloquear novidades@loja.example.test', exact: true }).click();
  await expect(page.getByText('novidades@loja.example.test está bloqueado: as mensagens novas vão para o lixo.')).toBeVisible();

  await page.reload();
  await open.click();
  const undo = page.getByRole('button', { name: 'Desbloquear novidades@loja.example.test', exact: true });
  await undo.click();
  await expect(undo).toHaveCount(0);
  await page.reload();
  await open.click();
  await expect(page.getByRole('table', { name: 'Remetentes com subscrição' })).toBeVisible();
  await expect(undo).toHaveCount(0);
});

test('outra pessoa da casa não vê a conta de correio de quem a ligou', async ({ page, browser }) => {
  await loginAs(page, OWNER);
  const viewer = await viewerPage(page, browser, VIEWER);
  await viewer.goto('/correio');
  await expect(viewer.getByRole('heading', { level: 1, name: 'Central de e-mails' })).toBeVisible();
  await expect(viewer.getByText('Ainda não ligou nenhuma conta de e-mail.', { exact: true })).toBeVisible();
  const refused = await viewer.request.get(`/api/v1/mail/accounts/${ACCOUNT_ID}/messages`);
  expect([403, 404]).toContain(refused.status());
});
