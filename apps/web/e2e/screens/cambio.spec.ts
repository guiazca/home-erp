import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Câmbio (RatesPage, manual rates used only by the reports).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the source and the values are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
// Order dependency (documented): Later tests use the source and rate of earlier ones: run the whole file, not one test with --grep.
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'cambio.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const TODAY = new Date().toISOString().slice(0, 10);

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** Records a rate through the API the screen uses; the starting state only. */
async function seedRate(page: Page, data: { rate: string; referenceDate: string; source: string }): Promise<void> {
  const response = await page.request.post('/api/v1/finance/exchange-rates', {
    data: { fromCurrency: 'BRL', toCurrency: 'EUR', ...data },
  });
  expect(response.ok()).toBeTruthy();
}

/** The rate field: its label changes with the pair, so it is found by its prefix. */
function rateField(page: Page) {
  return page.getByLabel(/^Taxa \(1 BRL = \? /);
}

test('o utilizador regista uma taxa e vê-a na tabela', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await goToScreen(page, 'Câmbio');

  await page.getByLabel('De', { exact: true }).fill('BRL');
  await expect(page.getByRole('heading', { level: 1, name: 'Taxas de câmbio (relatórios)' })).toBeVisible();
  await expect(page.getByText('Ainda não há taxas registadas.', { exact: true })).toBeVisible();
  await expect(page.getByText('Sem taxa, os valores noutras moedas ficam por converter nos relatórios.')).toBeVisible();

  await rateField(page).fill('0,165');
  await page.getByLabel('Fonte').fill('Fonte sintética');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/exchange-rates') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Registar taxa', exact: true }).click(),
  ]);
  await expect(page.getByRole('cell', { name: 'Fonte sintética', exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há taxas registadas.', { exact: true })).toHaveCount(0);
});

test('uma taxa que não se lê não é enviada e o campo diz porquê', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Câmbio');
  await page.getByLabel('De', { exact: true }).fill('BRL');
  await rateField(page).fill('1.2.3');
  await expect(page.getByText('Não é possível ler esta taxa. Exemplos: 0.165 ou 0,165.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Registar taxa', exact: true })).toBeDisabled();
});

test('uma falha ao carregar as taxas é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/exchange-rates', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/cambio');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há taxas registadas.', { exact: true })).toHaveCount(0);
});

test.describe('formulário de registo', () => {
  test('a data de referência começa em hoje', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await expect(page.getByLabel('Data de referência', { exact: true })).toHaveValue(TODAY);
  });

  test('as moedas passam a maiúsculas e a etiqueta da taxa acompanha o par', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    await page.getByLabel('Para', { exact: true }).fill('usd');
    await expect(page.getByLabel('Para', { exact: true })).toHaveValue('USD');
    await expect(page.getByLabel(/^Taxa \(1 BRL = \? USD\)/)).toBeVisible();
  });

  test('sem fonte, o formulário não é enviado e nada aparece na tabela', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    // Wait for the table to load before counting its rows.
    await expect(page.getByRole('cell', { name: 'Fonte sintética', exact: true })).toBeVisible();
    const rowsBefore = await page.getByRole('row').count();
    await rateField(page).fill('0,170');
    await page.getByRole('button', { name: 'Registar taxa', exact: true }).click();
    // The browser refuses the empty required field: the form stays filled and nothing is created.
    await expect(page.getByLabel('Fonte', { exact: true })).toHaveValue('');
    await expect(rateField(page)).toHaveValue('0,170');
    await expect(page.getByRole('row')).toHaveCount(rowsBefore);
  });

  test('uma fonte com menos de 3 caracteres não é enviada', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    // Wait for the table to load before counting its rows.
    await expect(page.getByRole('cell', { name: 'Fonte sintética', exact: true })).toBeVisible();
    const rowsBefore = await page.getByRole('row').count();
    await rateField(page).fill('0,170');
    await page.getByLabel('Fonte', { exact: true }).fill('ab');
    await page.getByRole('button', { name: 'Registar taxa', exact: true }).click();
    await expect(page.getByLabel('Fonte', { exact: true })).toHaveValue('ab');
    await expect(page.getByRole('row')).toHaveCount(rowsBefore);
  });

  test('uma taxa com vírgula é aceite e volta a aparecer com a vírgula', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    await rateField(page).fill('1.234,5');
    await expect(page.getByRole('button', { name: 'Registar taxa', exact: true })).toBeEnabled();
    await rateField(page).fill('0,1650');
    await page.getByLabel('Fonte', { exact: true }).fill('Fonte com vírgula');
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/exchange-rates') && r.request().method() === 'POST' && r.ok()),
      page.getByRole('button', { name: 'Registar taxa', exact: true }).click(),
    ]);
    await expect(page.getByRole('row').filter({ hasText: 'Fonte com vírgula' })).toContainText(/0,165/);
  });

  test('uma taxa com mais de 12 casas decimais é recusada no campo', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    // With a comma the decimals are read by the app's own rule (12 places); 13 places are refused.
    await rateField(page).fill('0,1234567890123');
    await expect(page.getByRole('button', { name: 'Registar taxa', exact: true })).toBeDisabled();
    await expect(rateField(page)).toHaveAttribute('aria-invalid', 'true');
  });

  test('uma falha do servidor ao registar aparece no ecrã e a taxa não entra na tabela', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await page.route('**/api/v1/finance/exchange-rates', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia ao registar.' }),
      });
    });
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    await rateField(page).fill('0,175');
    await page.getByLabel('Fonte', { exact: true }).fill('Fonte que falha');
    await page.getByRole('button', { name: 'Registar taxa', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Falha fictícia ao registar.');
    await expect(page.getByRole('cell', { name: 'Fonte que falha', exact: true })).toHaveCount(0);
  });

  test('sair com o formulário preenchido pede confirmação; «Voltar» mantém o que foi escrito', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    await rateField(page).fill('0,180');

    await goToScreen(page, 'Dashboard');
    const dialog = page.getByRole('dialog', { name: 'Sair sem guardar?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Taxas de câmbio (relatórios)' })).toBeVisible();
    await expect(rateField(page)).toHaveValue('0,180');
  });

  test('«Descartar alterações» sai sem registar a taxa', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    await rateField(page).fill('0,190');

    await goToScreen(page, 'Dashboard');
    await page.getByRole('dialog', { name: 'Sair sem guardar?' }).getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    // The discarded rate was not saved: coming back shows an empty field, and the table has no such rate.
    await goToScreen(page, 'Câmbio');
    await page.getByLabel('De', { exact: true }).fill('BRL');
    await expect(rateField(page)).toHaveValue('');
    await expect(page.getByRole('cell', { name: 'Fonte sintética', exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: /0,19/ })).toHaveCount(0);
  });
});

test.describe('tabela e correções', () => {
  test('uma correção é uma nova taxa para a mesma data: os dois registos ficam, nenhum se edita', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedRate(page, { rate: '0.1600', referenceDate: '2024-03-10', source: 'Primeira fonte' });
    await seedRate(page, { rate: '0.1650', referenceDate: '2024-03-10', source: 'Correção da fonte' });
    await goToScreen(page, 'Câmbio');
    await expect(page.getByRole('cell', { name: 'Primeira fonte', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Correção da fonte', exact: true })).toBeVisible();
    // Rates are never edited or removed from the screen.
    await expect(page.getByRole('button', { name: /Editar|Apagar|Eliminar/ })).toHaveCount(0);
  });

  test('a tabela mostra data, par, taxa e fonte de cada registo', async ({ page }) => {
    await loginAs(page, ACCOUNT);
    await seedRate(page, { rate: '0.1650', referenceDate: '2024-05-02', source: 'Fonte de colunas' });
    await goToScreen(page, 'Câmbio');
    const row = page.getByRole('row').filter({ hasText: 'Fonte de colunas' });
    await expect(row).toContainText('BRL → EUR');
    await expect(row).toContainText(/2024/);
    await expect(row).toContainText(/0[,.]165/);
    await expect(page.getByRole('columnheader', { name: 'Data', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Par', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Taxa', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Fonte', exact: true })).toBeVisible();
  });

  test('quem só pode ler vê as taxas mas não o formulário de registo', async ({ page }) => {
    // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
    await loginAs(page, ACCOUNT);
    await seedRate(page, { rate: '0.1700', referenceDate: '2024-06-01', source: 'Fonte só de leitura' });
    await page.route('**/api/v1/auth/me', async (route) => {
      const response = await route.fetch();
      const me = await response.json();
      await route.fulfill({ response, json: { ...me, readOnly: true } });
    });
    // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
    await page.goto('/');
    await goToScreen(page, 'Câmbio');
    await expect(page.getByRole('heading', { level: 1, name: 'Taxas de câmbio (relatórios)' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Fonte só de leitura', exact: true })).toBeVisible();
    await expect(page.getByLabel('Fonte', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Registar taxa', exact: true })).toHaveCount(0);
  });
});

test('«Carregar mais» traz a página seguinte quando há mais de 50 taxas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // 51 rates on 51 different days: the first page holds 50, the oldest rate is on the second.
  const dayOffset = (days: number) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - days);
    return date.toISOString().slice(0, 10);
  };
  for (let i = 0; i < 51; i += 1) {
    await seedRate(page, { rate: '0.165', referenceDate: dayOffset(i), source: `Fonte paginada ${i}` });
  }

  // Earlier tests of this file may have left rates too: the total is read from the server.
  const total = ((await (await page.request.get('/api/v1/finance/exchange-rates?limit=200')).json()) as { items: unknown[] }).items.length;
  expect(total).toBeGreaterThan(50);

  await goToScreen(page, 'Câmbio');
  const rows = page.getByRole('table').first().locator('tbody tr');
  const more = page.getByRole('button', { name: 'Carregar mais', exact: true });
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole('cell', { name: 'Fonte paginada 50', exact: true })).toHaveCount(0);

  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/finance/exchange-rates?cursor=') && r.ok()), more.click()]);
  await expect(rows).toHaveCount(total);
  await expect(page.getByRole('cell', { name: 'Fonte paginada 50', exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);
});
