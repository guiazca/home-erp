import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount } from './seed.helper';

// Screen test: Calendário (CalendarPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the titles below are test values.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
// Order dependency (documented): Later tests use the events of earlier ones (the series of the 'Série sintética' test, for example): run the whole file, not one test with --grep.
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'calendario.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const EVENT = 'Evento sintético';
const TODAY_ISO = new Date().toISOString().slice(0, 10);

/** A day next to today in the same month, so the event shows in the month on screen. */
function neighbourDay(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + (date.getUTCDate() <= 27 ? 1 : -1));
  return date.toISOString().slice(0, 10);
}

/** Creates an event through the calendar form, starting today unless a date is given. */
async function createEvent(page: Page, title: string, options: { date?: string; repeat?: string } = {}): Promise<void> {
  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.getByLabel('Título', { exact: true }).fill(title);
  await page.getByLabel('Data (ou primeira data)').fill(options.date ?? TODAY_ISO);
  if (options.repeat) await page.getByLabel('Repetição', { exact: true }).selectOption(options.repeat);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/calendar/events') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
}

/** The detail panel of one event, opened from the calendar. */
function detailOf(page: Page, title: string) {
  return page.getByRole('region', { name: `Detalhe: ${title}`, exact: true });
}

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o utilizador escreve um evento e vê-o no calendário', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Calendário');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByText('Nada por resolver.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Novo evento', exact: true }).click();
  await page.getByLabel('Título', { exact: true }).fill(EVENT);
  await page.getByLabel('Data (ou primeira data)').fill(new Date().toISOString().slice(0, 10));
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/calendar/events') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('button', { name: new RegExp(EVENT) }).first()).toBeVisible();
});

test('uma falha ao carregar o calendário é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/calendar?*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Calendário');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Nada por resolver.', { exact: true })).toHaveCount(0);
});

test('marcar como concluído tira o evento da lista por resolver; os meses mudam com as setas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Calendário');
  const monthTitle = page.locator('#month-title');
  const first = await monthTitle.textContent();

  await page.getByRole('button', { name: 'Mês seguinte', exact: true }).click();
  await expect(monthTitle).not.toHaveText(first ?? '');
  await page.getByRole('button', { name: 'Mês anterior', exact: true }).click();
  await expect(monthTitle).toHaveText(first ?? '');

  await page
    .getByRole('button', { name: new RegExp(EVENT) })
    .first()
    .click();
  await expect(detailOf(page, EVENT)).toBeVisible();
  await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/calendar\/events\/[^/]+\/occurrences\//.test(r.url()) && r.request().method() === 'PUT' && r.ok(),
    ),
    detailOf(page, EVENT).getByRole('button', { name: 'Marcar como concluído', exact: true }).click(),
  ]);
  await expect(detailOf(page, EVENT)).toHaveCount(0);
  await expect(page.getByText('Nada por resolver.', { exact: true })).toBeVisible();
});

test('mudar só uma data move a ocorrência para outro dia, e cancelar a data tira-a da lista', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Calendário');
  await createEvent(page, 'Evento para mover');

  const moved = neighbourDay();
  await page
    .getByRole('button', { name: /Evento para mover/ })
    .first()
    .click();
  await expect(detailOf(page, 'Evento para mover')).toBeVisible();
  await detailOf(page, 'Evento para mover').getByLabel('Mudar só esta data para', { exact: true }).fill(moved);
  await Promise.all([
    page.waitForResponse((r) => /\/occurrences\//.test(r.url()) && r.request().method() === 'PUT' && r.ok()),
    detailOf(page, 'Evento para mover').getByRole('button', { name: 'Mover', exact: true }).click(),
  ]);
  // The event now sits on the new day of the month.
  await expect(page.locator(`td:has(time[datetime="${moved}"])`).getByRole('button', { name: /Evento para mover/ })).toBeVisible();

  await page
    .locator(`td:has(time[datetime="${moved}"])`)
    .getByRole('button', { name: /Evento para mover/ })
    .click();
  await Promise.all([
    page.waitForResponse((r) => /\/occurrences\//.test(r.url()) && r.request().method() === 'PUT' && r.ok()),
    detailOf(page, 'Evento para mover').getByRole('button', { name: 'Cancelar esta data', exact: true }).click(),
  ]);
  await expect(page.getByText('Nada por resolver.', { exact: true })).toBeVisible();
});

test('remover um evento pede confirmação; «Não remover» mantém-no e a remoção confirmada apaga-o', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Calendário');
  await createEvent(page, 'Evento para remover');

  await page
    .getByRole('button', { name: /Evento para remover/ })
    .first()
    .click();
  await detailOf(page, 'Evento para remover').getByRole('button', { name: 'Remover evento', exact: true }).click();
  await expect(
    detailOf(page, 'Evento para remover').getByText('Remover «Evento para remover»? Não se pode desfazer.', { exact: true }),
  ).toBeVisible();
  await detailOf(page, 'Evento para remover').getByRole('button', { name: 'Não remover', exact: true }).click();
  await expect(detailOf(page, 'Evento para remover').getByRole('button', { name: 'Remover evento', exact: true })).toBeVisible();

  await detailOf(page, 'Evento para remover').getByRole('button', { name: 'Remover evento', exact: true }).click();
  await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/v1\/finance\/calendar\/events\/[^/]+$/.test(r.url()) && r.request().method() === 'DELETE' && r.ok(),
    ),
    detailOf(page, 'Evento para remover').getByRole('button', { name: 'Confirmar remoção', exact: true }).click(),
  ]);
  await expect(detailOf(page, 'Evento para remover')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Evento para remover/ })).toHaveCount(0);
});

test('uma série mensal abre a edição da série com a repetição, e terminá-la mantém só as datas já marcadas', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Calendário');
  await createEvent(page, 'Série sintética', { repeat: 'MONTHLY' });

  // What the form promises is «Mantém as datas já marcadas; deixa de mostrar as outras»: mark this month's date.
  await page
    .getByRole('button', { name: /Série sintética/ })
    .first()
    .click();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/occurrences/') && r.request().method() === 'PUT' && r.ok()),
    detailOf(page, 'Série sintética').getByRole('button', { name: 'Marcar como concluído', exact: true }).click(),
  ]);
  await expect(detailOf(page, 'Série sintética')).toHaveCount(0);

  await page
    .getByRole('button', { name: /Série sintética/ })
    .first()
    .click();
  await detailOf(page, 'Série sintética').getByRole('button', { name: 'Editar a série', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar evento', exact: true })).toBeVisible();
  await expect(page.getByLabel('Repetição', { exact: true })).toHaveValue('MONTHLY');

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/calendar\/events\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    page
      .getByRole('button', { name: 'Terminar a série', exact: true })
      .click()
      .then(() => page.getByRole('dialog').getByRole('button', { name: 'Confirmar e terminar', exact: true }).click()),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Editar evento', exact: true })).toHaveCount(0);

  // The series stops: the next month no longer shows it, and the date already marked stays.
  const monthTitle = page.locator('#month-title');
  const current = await monthTitle.textContent();
  await page.getByRole('button', { name: 'Mês seguinte', exact: true }).click();
  await expect(monthTitle).not.toHaveText(current ?? '');
  await expect(page.getByRole('button', { name: /Série sintética/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mês anterior', exact: true }).click();
  await expect(monthTitle).toHaveText(current ?? '');
  await expect(page.getByRole('button', { name: /Série sintética/ }).first()).toBeVisible();
});

test('quem só pode ler vê o calendário sem «Novo evento» nem ações sobre os eventos', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // Its own event: the series of the previous test is already ended.
  await goToScreen(page, 'Calendário');
  await createEvent(page, 'Série de leitura', { repeat: 'MONTHLY' });
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  await page.goto('/');
  await goToScreen(page, 'Calendário');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo evento', exact: true })).toHaveCount(0);
  await page
    .getByRole('button', { name: /Série de leitura/ })
    .first()
    .click();
  await expect(detailOf(page, 'Série de leitura')).toBeVisible();
  await expect(detailOf(page, 'Série de leitura').getByRole('button', { name: 'Marcar como concluído', exact: true })).toHaveCount(0);
  await expect(detailOf(page, 'Série de leitura').getByRole('button', { name: 'Remover evento', exact: true })).toHaveCount(0);
});

test('a projeção dos próximos 12 meses segue a conta escolhida no filtro e diz quando não há compromissos', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const chosen = { name: 'Conta da projeção A', amount: '31.70', shown: /31,70/ };
  const other = { name: 'Conta da projeção B', amount: '44.90', shown: /44,90/ };
  const accountId = await createAccount(page, chosen.name);
  const otherId = await createAccount(page, other.name);
  await createAccount(page, 'Conta sem compromissos');
  const seedCharge = async (name: string, amount: string, onAccount: string) => {
    const response = await page.request.post('/api/v1/finance/recurring', {
      data: {
        name,
        accountId: onAccount,
        frequency: 'MONTHLY',
        dayOfMonth: Number(TODAY_ISO.slice(8)),
        currency: 'EUR',
        startDate: TODAY_ISO,
        expectedAmount: amount,
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  };
  await seedCharge('Compromisso A', chosen.amount, accountId);
  await seedCharge('Compromisso B', other.amount, otherId);
  await goToScreen(page, 'Calendário');

  const projection = page.getByRole('region', { name: 'Compromissos dos próximos 12 meses', exact: true });
  const rowsOf = (account: { name: string; shown: RegExp }) =>
    projection.getByRole('row').filter({ hasText: account.name }).filter({ hasText: account.shown });
  const filters = page.getByRole('group', { name: 'Filtros', exact: true });
  const chooseAccount = (label: string) => filters.getByLabel('Conta ou cartão', { exact: true }).selectOption({ label });
  // Without a filter both accounts are there, so that a missing one below means the filter works.
  await expect(rowsOf(chosen).first()).toBeVisible();
  await expect(rowsOf(other).first()).toBeVisible();

  await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes('/api/v1/finance/calendar/projection') && r.url().includes(`accountId=${accountId}`) && r.ok(),
    ),
    chooseAccount(chosen.name),
  ]);
  await expect(rowsOf(other)).toHaveCount(0);
  await expect(rowsOf(chosen).first()).toBeVisible();

  await chooseAccount('Conta sem compromissos');
  await expect(projection.getByText('Sem compromissos nos próximos 12 meses para estes filtros.', { exact: true })).toBeVisible();
  await expect(projection.getByRole('row')).toHaveCount(0);
});
