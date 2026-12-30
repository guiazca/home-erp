import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAndOpen, registerAccount } from './auth.helper';
import { seedSql } from './seed-sql.helper';

// Screen test: Monitor de jogos (FreeOffersPage). The offers come from a store that is not contacted
// here, so they are written in the database as the reader leaves them. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de jogos sintético',
  email: 'jogos.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('mostra o que está grátis agora, com a ligação à loja, e porque é que o resto não se resgata', async ({ page }) => {
  await registerAccount(page, OWNER);
  expect((await page.request.post('/api/v1/apps/game-deals/install', { data: {} })).ok()).toBeTruthy();
  seedSql(`
    DELETE FROM game_deals.free_offer_catalog_entries;
    DELETE FROM game_deals.supplier_checks;
    INSERT INTO game_deals.free_offer_catalog_entries
      (key, supplier, "supplierId", title, url, kind, currency, "endsAt", active, "lastSeenAt", "updatedAt")
    SELECT 'epic:' || id, 'epic', id, title, 'https://store.example.test/' || id, 'PERMANENT', currency, now() + ends::interval, active, now(), now()
    FROM (VALUES
      ('gratis', 'Jogo grátis sintético', 'EUR', '2 days', true),
      ('acabou', 'Jogo terminado sintético', 'EUR', '-1 hour', true),
      ('fora', 'Jogo noutra moeda sintético', 'USD', '2 days', true),
      ('antigo', 'Jogo retirado sintético', 'EUR', '2 days', false)
    ) AS offer (id, title, currency, ends, active);
    INSERT INTO game_deals.supplier_checks (supplier, "lastAttemptAt", "lastSuccessAt") VALUES ('epic', now(), now());
  `);

  await page.goto('/jogos-gratis');
  const table = page.getByRole('table', { name: 'Ofertas grátis' });
  const rowOf = (title: string) => table.getByRole('row').filter({ hasText: title });
  await expect(rowOf('Jogo grátis sintético')).toContainText('Grátis agora');
  await expect(page.getByRole('link', { name: 'Ver na loja Jogo grátis sintético' })).toHaveAttribute(
    'href',
    'https://store.example.test/gratis',
  );
  await expect(rowOf('Jogo terminado sintético')).toContainText('Expirado');
  await expect(rowOf('Jogo noutra moeda sintético')).toContainText('Moeda não suportada');
  await expect(rowOf('Jogo retirado sintético')).toHaveCount(0);
  await expect(page.getByText(/^Loja lida em /)).toBeVisible();
});

test('uma leitura falhada avisa que a lista pode estar desatualizada', async ({ page }) => {
  seedSql(`UPDATE game_deals.supplier_checks SET "lastAttemptAt" = now(), "lastFailure" = 'internal' WHERE supplier = 'epic';`);

  await loginAndOpen(page, OWNER, '/jogos-gratis');
  await expect(page.getByText(/^Não foi possível ler a loja\. A lista é da leitura de /)).toBeVisible();
  await expect(page.getByText('Jogo grátis sintético')).toBeVisible();
});

test('«Já resgatei» fica guardado depois de recarregar, e desfaz-se', async ({ page }) => {
  await loginAndOpen(page, OWNER, '/jogos-gratis');
  const row = page.getByRole('row').filter({ hasText: 'Jogo grátis sintético' });

  await page.getByRole('button', { name: 'Marcar Jogo grátis sintético como resgatado' }).click();
  await expect(row).toContainText('Já possui');
  await page.reload();
  await expect(row).toContainText('Já possui');

  await page.getByRole('button', { name: 'Desmarcar Jogo grátis sintético como resgatado' }).click();
  await expect(row).toContainText('Grátis agora');
  await page.reload();
  await expect(row).toContainText('Grátis agora');
});
