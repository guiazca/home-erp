import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Recorrências (RecurringPage).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only: the names below are test values.
// Each test creates the rules it needs with unique names, so the tests do not depend on each other.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'recorrencias.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const TODAY = new Date().toISOString().slice(0, 10);

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** Creates a monthly rule with a fixed amount through the API the page itself uses. */
async function seedRule(page: Page, name: string, amount = '30.00'): Promise<string> {
  const created = await page.request.post('/api/v1/finance/recurring', {
    data: {
      name,
      frequency: 'MONTHLY',
      dayOfMonth: Number(TODAY.slice(8)),
      toleranceDays: 5,
      variancePercent: '10',
      currency: 'EUR',
      startDate: TODAY,
      isVariable: false,
      expectedAmount: amount,
    },
  });
  expect(created.ok()).toBeTruthy();
  const body = (await created.json()) as { id: string };
  return body.id;
}

/** Every table row that mentions a rule, in the list or in the upcoming charges. */
function rowsOf(page: Page, name: string) {
  return page.getByRole('row').filter({ hasText: name });
}

test('o utilizador cria uma recorrência de valor fixo e vê a próxima cobrança', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Recorrências');
  await expect(page.getByRole('heading', { level: 1, name: 'Recorrências' })).toBeVisible();
  await expect(page.getByText('Sem vencimentos previstos.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há recorrências.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ex.: renda, ginásio, seguros, subscrições, contas de serviços.', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Nova recorrência', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova recorrência' })).toBeVisible();
  await page.getByLabel('Nome', { exact: true }).fill('Ginásio sintético');
  await page.getByLabel('Valor esperado (EUR)', { exact: true }).fill('45,00');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/recurring') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar recorrência', exact: true }).click(),
  ]);

  // The form closes and the rule appears in both tables.
  await expect(page.getByRole('heading', { level: 2, name: 'Nova recorrência' })).toHaveCount(0);
  const listRow = page.getByRole('row').filter({ hasText: 'Ginásio sintético' }).filter({ hasText: 'Mensal' });
  await expect(listRow).toContainText('45,00');
  await expect(listRow.getByText('Ativa', { exact: true })).toBeVisible();
  await expect(page.getByText('Sem vencimentos previstos.', { exact: true })).toHaveCount(0);
  await expect(rowsOf(page, 'Ginásio sintético').filter({ hasText: 'Esperada' }).first()).toBeVisible();
});

test('uma recorrência de valor variável não pede montante e mostra «Variável»', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Recorrências');
  await page.getByRole('button', { name: 'Nova recorrência', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Eletricidade sintética');
  await page.getByLabel('Valor variável (ex.: eletricidade)', { exact: true }).check();
  await expect(page.getByLabel('Valor esperado (EUR)', { exact: true })).toBeDisabled();
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/recurring') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar recorrência', exact: true }).click(),
  ]);
  await expect(rowsOf(page, 'Eletricidade sintética').filter({ hasText: 'Variável' }).first()).toBeVisible();
});

test('o formulário não é enviado sem nome nem com dia do mês fora de 1 a 31', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Recorrências');
  await page.getByRole('button', { name: 'Nova recorrência', exact: true }).click();
  // Count the requests that would create a rule: an invalid form must send none of them.
  const rulePosts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/v1/finance/recurring') && request.method() === 'POST') rulePosts.push(request.url());
  });

  await page.getByLabel('Dia do mês', { exact: true }).fill('40');
  await page.getByRole('button', { name: 'Criar recorrência', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Nova recorrência' })).toBeVisible();

  await page.getByLabel('Dia do mês', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Criar recorrência', exact: true }).click();
  // The name is required: the browser keeps the form open and says which field is missing.
  await expect(page.getByLabel('Nome', { exact: true })).toHaveJSProperty('validity.valueMissing', true);
  await expect(page.getByRole('heading', { level: 2, name: 'Nova recorrência' })).toBeVisible();
  expect(rulePosts).toHaveLength(0);
});

test('a frequência semanal esconde o dia do mês', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Recorrências');
  await page.getByRole('button', { name: 'Nova recorrência', exact: true }).click();
  await expect(page.getByLabel('Dia do mês', { exact: true })).toBeVisible();
  await page.getByLabel('Frequência', { exact: true }).selectOption({ label: 'Semanal' });
  await expect(page.getByLabel('Dia do mês', { exact: true })).toHaveCount(0);
  await page.getByLabel('Frequência', { exact: true }).selectOption({ label: 'Mensal' });
  await expect(page.getByLabel('Dia do mês', { exact: true })).toBeVisible();
});

test('Cancelar fecha o formulário sem criar a recorrência', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Recorrências');
  await page.getByRole('button', { name: 'Nova recorrência', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Recorrência cancelada');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toHaveCount(0);
  await expect(rowsOf(page, 'Recorrência cancelada')).toHaveCount(0);
});

test('editar altera o nome e o valor, e a edição explica o que se regenera', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedRule(page, 'Seguro sintético', '30.00');
  await goToScreen(page, 'Recorrências');
  await page
    .getByRole('row')
    .filter({ hasText: 'Seguro sintético' })
    .filter({ hasText: 'Mensal' })
    .getByRole('button', { name: 'Editar', exact: true })
    .click();

  await expect(page.getByRole('heading', { level: 2, name: 'Editar «Seguro sintético»' })).toBeVisible();
  await expect(
    page.getByText('Mudar a frequência, o dia ou o valor regenera as próximas cobranças esperadas', { exact: false }),
  ).toBeVisible();
  await page.getByLabel('Nome', { exact: true }).fill('Seguro sintético renovado');
  await page.getByLabel('Valor esperado (EUR)', { exact: true }).fill('60,00');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/recurring/') && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar alterações', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Editar «Seguro sintético»' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Seguro sintético renovado' }).filter({ hasText: '60,00' }).first()).toBeVisible();
});

test('pausar tira a recorrência dos próximos vencimentos e reativar devolve-a', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedRule(page, 'Subscrição sintética');
  await goToScreen(page, 'Recorrências');
  const listRow = page.getByRole('row').filter({ hasText: 'Subscrição sintética' }).filter({ hasText: 'Mensal' });
  await expect(rowsOf(page, 'Subscrição sintética').filter({ hasText: 'Esperada' }).first()).toBeVisible();

  await listRow.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(listRow.getByText('Pausada', { exact: true })).toBeVisible();
  // Only the list row remains: a paused rule has no upcoming charges.
  await expect(rowsOf(page, 'Subscrição sintética')).toHaveCount(1);

  await listRow.getByRole('button', { name: 'Reativar', exact: true }).click();
  await expect(listRow.getByText('Ativa', { exact: true })).toBeVisible();
  await expect(rowsOf(page, 'Subscrição sintética').filter({ hasText: 'Esperada' }).first()).toBeVisible();
});

test('descartar uma cobrança pede o motivo e ela sai dos vencimentos, com o motivo no histórico', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedRule(page, 'Renda sintética');
  await goToScreen(page, 'Recorrências');
  const upcomingRow = page.getByRole('row').filter({ hasText: 'Renda sintética' }).filter({ hasText: 'Esperada' }).first();
  await expect(upcomingRow).toBeVisible();

  await upcomingRow.getByRole('button', { name: /^Descartar a cobrança Renda sintética/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Descartar esta cobrança?' });
  await expect(dialog).toContainText('Deixa de ser esperada ou de aparecer em falta.');
  // A reason of two letters keeps the button disabled and says why; nothing is sent.
  await dialog.getByLabel('Motivo (pelo menos 3 caracteres)', { exact: true }).fill('ab');
  await expect(dialog.getByRole('button', { name: 'Descartar cobrança', exact: true })).toBeDisabled();
  await expect(dialog.getByText('O motivo tem de ter pelo menos 3 caracteres.', { exact: true })).toBeVisible();
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Motivo (pelo menos 3 caracteres)', { exact: true }).fill('Não se repete este mês');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/dismiss') && r.request().method() === 'POST' && r.ok()),
    dialog.getByRole('button', { name: 'Descartar cobrança', exact: true }).click(),
  ]);
  await expect(dialog).toHaveCount(0);

  const ruleRow = page.getByRole('row').filter({ hasText: 'Renda sintética' }).filter({ hasText: 'Mensal' });
  await expect(ruleRow.getByText('Cobranças descartadas (1)', { exact: true })).toBeVisible();
  await ruleRow.getByText('Cobranças descartadas (1)', { exact: true }).click();
  await expect(ruleRow.getByText('Não se repete este mês', { exact: false })).toBeVisible();
});

test('com mais de dez vencimentos, a lista mostra só os dez mais próximos', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  for (const name of ['Vencimento um', 'Vencimento dois', 'Vencimento três', 'Vencimento quatro']) {
    await seedRule(page, `${name} sintético`);
  }
  await goToScreen(page, 'Recorrências');
  await expect(page.getByText('Mostram-se só os 10 vencimentos mais próximos.', { exact: true })).toBeVisible();
  // The message is not enough: the upcoming-dues table must show exactly ten rows.
  const upcoming = page
    .locator('section.card')
    .filter({ has: page.getByText('Mostram-se só os 10 vencimentos mais próximos.', { exact: true }) });
  await expect(upcoming.locator('tbody tr')).toHaveCount(10);
});

test('quem só pode ler não vê ações de criar, editar, pausar nem descartar', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await seedRule(page, 'Recorrência só de leitura');
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Recorrências');
  await expect(page.getByRole('heading', { level: 1, name: 'Recorrências' })).toBeVisible();
  await expect(rowsOf(page, 'Recorrência só de leitura').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nova recorrência', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Descartar a cobrança/ })).toHaveCount(0);
});

test('uma falha ao carregar as recorrências é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/recurring', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Recorrências');
  await expect(page.getByText('Falha fictícia do servidor.', { exact: true })).toBeVisible();
  await expect(page.getByText('Ainda não há recorrências.', { exact: true })).toHaveCount(0);
});

/** An ISO date (YYYY-MM-DD) the given number of days after today. */
function daysAhead(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

test('uma assinatura cancelada com data de fim mostra a última cobrança e quando termina', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Recorrências');
  await page.getByRole('button', { name: 'Nova recorrência', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Assinatura cancelada sintética');
  await page.getByLabel('Valor esperado (EUR)', { exact: true }).fill('9,99');
  await page.getByLabel('Primeira data', { exact: true }).fill(TODAY);
  await page.getByLabel('Data de fim (opcional, ex.: subscrição cancelada)', { exact: true }).fill(daysAhead(90));

  // The end date asks how the last charge is paid and shows the last charge the rule will make.
  await expect(page.getByLabel('Forma de pagamento', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Última cobrança: \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/recurring') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar recorrência', exact: true }).click(),
  ]);
  const listRow = page.getByRole('row').filter({ hasText: 'Assinatura cancelada sintética' }).filter({ hasText: 'Mensal' });
  // The end date typed in the form is the one shown: day/month/year (the format of the CSV exports).
  const end = daysAhead(90).split('-');
  await expect(listRow.getByText(`Termina em ${end[2]}/${end[1]}/${end[0]}`, { exact: true })).toBeVisible();
  await expect(listRow.getByText('Ativa', { exact: true })).toBeVisible();
});
