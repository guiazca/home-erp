import { type Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';
import { createAccount, findCategoryId } from './seed.helper';

// Screen test: Atenção (InboxPage, /atencao).
// Starts from an empty development database. The first user is created through
// the app's own registration. Synthetic data only.
// The items come from the server's own checks: a benefit balance that expires soon, and a bill
// that falls due soon. The API calls below only set that starting state; every action is a click.

/**
 * Dates are counted in the server's time zone (Europe/Lisbon, the same as the backend's
 * "vence em N dias"), not in UTC: near midnight the two calendars disagree by one day.
 */
const SERVER_TIME_ZONE = 'Europe/Lisbon';
const lisbonDay = new Intl.DateTimeFormat('en-CA', { timeZone: SERVER_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The ISO date (YYYY-MM-DD) of the server's today, shifted by the given number of days. */
function lisbonDateShifted(days: number): string {
  const [year, month, day] = lisbonDay.format(new Date()).split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

const TODAY = lisbonDateShifted(0);

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'atencao.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

/** An ISO date (YYYY-MM-DD) the given number of days after today. */
function daysFromToday(days: number): string {
  return lisbonDateShifted(days);
}

/** The DD/MM/YYYY form the validity titles use. */
function brDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** Creates a benefit card with a balance that expires in `daysUntilExpiry` days; the starting state only. */
async function seedExpiringBalance(page: Page, cardName: string, daysUntilExpiry: number): Promise<void> {
  const created = await page.request.post('/api/v1/finance/benefit-cards', {
    data: { name: cardName, currency: 'EUR', country: 'PT', openingBalance: '0.00', openingBalanceDate: daysFromToday(-30) },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };
  const topUp = await page.request.post(`/api/v1/finance/benefit-cards/${id}/top-ups`, {
    data: {
      amount: '20.00',
      date: daysFromToday(-1),
      validUntil: daysFromToday(daysUntilExpiry),
      idempotencyKey: `atencao-${daysUntilExpiry}-${Date.now()}`,
    },
  });
  expect(topUp.ok()).toBeTruthy();
}

/** Creates a provider and an unpaid bill due in `daysAhead` days; the starting state only. */
async function seedBillDueIn(page: Page, daysAhead: number, totalAmount: string): Promise<void> {
  const provider = await page.request.post('/api/v1/finance/providers', {
    data: { name: 'Fornecedor sintético da atenção', serviceType: 'electricity', country: 'PT' },
  });
  expect(provider.ok()).toBeTruthy();
  const providerId = ((await provider.json()) as { id: string }).id;
  const bill = await page.request.post('/api/v1/finance/bills', {
    data: {
      providerId,
      periodStart: daysFromToday(-40),
      periodEnd: daysFromToday(-10),
      issueDate: daysFromToday(-5),
      dueDate: daysFromToday(daysAhead),
      totalAmount,
      currency: 'EUR',
    },
  });
  expect(bill.ok()).toBeTruthy();
}

/** A supplier and a contract of it: the alerts of rules on this contract form one group. */
async function seedContract(page: Page): Promise<string> {
  const provider = await page.request.post('/api/v1/finance/providers', {
    data: { name: 'Fornecedor do grupo da atenção', serviceType: 'telecom', country: 'PT' },
  });
  expect(provider.ok()).toBeTruthy();
  const providerId = ((await provider.json()) as { id: string }).id;
  const contract = await page.request.post('/api/v1/finance/contracts', {
    data: { providerId, name: 'Contrato do grupo sintético', currency: 'EUR', startDate: TODAY, contractedAmount: '30.00' },
  });
  expect(contract.ok(), `contract: ${contract.status()} ${await contract.text()}`).toBeTruthy();
  return ((await contract.json()) as { id: string }).id;
}

/** The inbox item whose title names this card. */
function itemFor(page: Page, cardName: string) {
  return page.locator('article.card').filter({ hasText: cardName });
}

/** Presses «Verificar agora» and waits for the server to finish the checks. */
async function runChecks(page: Page): Promise<void> {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/finance/inbox/run-checks') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Verificar agora', exact: true }).click(),
  ]);
}

test('sem itens, a Atenção diz que nada precisa de atenção e tem o botão de verificação', async ({ page }) => {
  await registerAccount(page, ACCOUNT);

  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/finance/inbox') && r.ok()),
    goToScreen(page, 'Precisa de atenção'),
  ]);
  await expect(page.getByRole('heading', { level: 1, name: 'Precisa de atenção' })).toBeVisible();
  await expect(page.getByText('O que o sistema encontrou e ainda não foi resolvido.', { exact: true })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
  await expect(page.getByText('Quando o sistema encontrar uma divergência', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toBeVisible();
  // No deadline list while nothing is due.
  await expect(page.getByRole('heading', { level: 2, name: 'Prazos a cumprir' })).toHaveCount(0);
});

test('«Verificar agora» corre as verificações e a lista continua vazia se nada for encontrado', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Precisa de atenção');
  await runChecks(page);
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
});

test('a verificação que falha não apaga a lista nem mostra sucesso', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/inbox/run-checks', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia na verificação.' }),
    }),
  );
  await goToScreen(page, 'Precisa de atenção');
  await page.getByRole('button', { name: 'Verificar agora', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Precisa de atenção' })).toBeVisible();
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toBeEnabled();
  await page.unroute('**/api/v1/finance/inbox/run-checks');
});

test('uma falha ao carregar a fila é dita, não mostra um ecrã vazio', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/inbox*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await page.goto('/atencao');
  await expect(page.getByRole('alert')).toContainText('Falha fictícia do servidor.');
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/finance/inbox*');
});

test('uma falha nos prazos a cumprir é dita na secção, sem esconder a fila', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/finance/calendar/alerts*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia nos prazos.' }),
    }),
  );
  await goToScreen(page, 'Precisa de atenção');
  await expect(page.getByText('Não foi possível carregar os prazos a cumprir.', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
  await page.unroute('**/api/v1/finance/calendar/alerts*');
});

test('uma fatura a vencer em 2 dias aparece em «Prazos a cumprir», com o valor e a ligação à origem', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedBillDueIn(page, 2, '75.00');

  await page.goto('/');
  await goToScreen(page, 'Precisa de atenção');
  const deadlines = page.locator('section.card').filter({ has: page.getByRole('heading', { level: 2, name: 'Prazos a cumprir' }) });
  await expect(deadlines).toBeVisible();
  await expect(deadlines.getByText('Pagamentos por fazer, em atraso ou com vencimento nos próximos', { exact: false })).toBeVisible();
  await expect(deadlines.getByText('Vence em 2 dias', { exact: true })).toBeVisible();
  await expect(deadlines.getByText(/75,00\s*€/)).toBeVisible();
  // The link goes to the bill's own page: a path that ends with an id, not just any non-empty href.
  await expect(deadlines.getByRole('link', { name: 'Abrir origem', exact: true })).toHaveAttribute('href', /^\/[^#]*[0-9a-f-]{8,}$/);
  // Still no item in the queue: a deadline is shown beside it, not as an action item.
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
});

test('«Verificar agora» cria um item de saldo a expirar, com o seu tipo e a sua severidade', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedExpiringBalance(page, 'Cartão validade A', 5);

  await goToScreen(page, 'Precisa de atenção');
  await runChecks(page);
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toHaveCount(0);
  const item = itemFor(page, 'Cartão validade A');
  await expect(
    item.getByRole('heading', { level: 2, name: `Saldo alimentação a expirar em ${brDate(daysFromToday(5))}: Cartão validade A` }),
  ).toBeVisible();
  await expect(item.locator('.badge', { hasText: 'A rever' })).toBeVisible();
  await expect(item.locator('.badge', { hasText: 'Saldo alimentação a expirar' })).toBeVisible();
  await expect(item.getByText('Saldo de 20,00 EUR com validade até', { exact: false })).toBeVisible();
  await expect(item.getByText(/impacto 20,00\s*€/)).toBeVisible();
  // A validity item has no discrepancy evidence, so it has no evidence button and no reason form.
  await expect(item.getByRole('button', { name: 'Ver evidência', exact: true })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Guardar motivo', exact: true })).toHaveCount(0);
});

test('«Adiar 7 dias» tira o item da lista; uma nova verificação não o volta a criar', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // Its own item, seeded here: it does not depend on the test above having run first.
  await seedExpiringBalance(page, 'Cartão adiar sintético', 5);
  await goToScreen(page, 'Precisa de atenção');
  const item = itemFor(page, 'Cartão adiar sintético');
  await expect(item).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/inbox\/[^/]+\/snooze$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    item.getByRole('button', { name: 'Adiar 7 dias', exact: true }).click(),
  ]);
  await expect(itemFor(page, 'Cartão adiar sintético')).toHaveCount(0);
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();

  await runChecks(page);
  await expect(itemFor(page, 'Cartão adiar sintético')).toHaveCount(0);
});

test('«Resolvido» tira o item da lista, e «Ignorar» tira o seguinte', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedExpiringBalance(page, 'Cartão validade B', 6);
  await seedExpiringBalance(page, 'Cartão validade C', 7);

  await goToScreen(page, 'Precisa de atenção');
  await runChecks(page);
  await expect(itemFor(page, 'Cartão validade B')).toBeVisible();
  await expect(itemFor(page, 'Cartão validade C')).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/inbox\/[^/]+\/resolve$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    itemFor(page, 'Cartão validade B')
      .getByRole('button', { name: 'Resolvido', exact: true })
      .click()
      .then(() => page.getByRole('dialog').getByRole('button', { name: 'Confirmar resolução', exact: true }).click()),
  ]);
  await expect(itemFor(page, 'Cartão validade B')).toHaveCount(0);
  await expect(itemFor(page, 'Cartão validade C')).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/inbox\/[^/]+\/resolve$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    itemFor(page, 'Cartão validade C')
      .getByRole('button', { name: 'Ignorar', exact: true })
      .click()
      .then(() => page.getByRole('dialog').getByRole('button', { name: 'Confirmar e ignorar', exact: true }).click()),
  ]);
  await expect(itemFor(page, 'Cartão validade C')).toHaveCount(0);
  await expect(page.getByText('Nada precisa da sua atenção.', { exact: true })).toBeVisible();
});

test('quem só pode ler vê os itens, sem o botão de verificar nem as ações', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await seedExpiringBalance(page, 'Cartão validade D', 8);
  await goToScreen(page, 'Precisa de atenção');
  await runChecks(page);
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  // A full load asks for /auth/me again; the app would otherwise keep the answer it already has.
  await page.goto('/');
  await goToScreen(page, 'Precisa de atenção');
  await expect(page.getByRole('heading', { level: 1, name: 'Precisa de atenção' })).toBeVisible();
  await expect(itemFor(page, 'Cartão validade D')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verificar agora', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Resolvido', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Adiar 7 dias', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ignorar', exact: true })).toHaveCount(0);
});

/**
 * Creates a fixed-amount rule of 30 € whose charge is then paid with a 60 € expense: the server
 * records a discrepancy (+100%, above the 10% tolerance) with its evidence. Starting state only;
 * the test then works on the item through the screen.
 */
async function seedDivergence(page: Page, ruleName: string, contractId?: string): Promise<void> {
  const created = await page.request.post('/api/v1/finance/recurring', {
    data: {
      ...(contractId ? { contractId } : {}),
      name: ruleName,
      frequency: 'MONTHLY',
      dayOfMonth: Number(TODAY.slice(8)),
      toleranceDays: 5,
      variancePercent: '10',
      currency: 'EUR',
      startDate: TODAY,
      isVariable: false,
      expectedAmount: '30.00',
    },
  });
  expect(created.ok()).toBeTruthy();
  const ruleId = ((await created.json()) as { id: string }).id;
  const rules = (await (await page.request.get('/api/v1/finance/recurring')).json()) as {
    id: string;
    nextCharges: { id: string }[];
  }[];
  const chargeId = rules.find((r) => r.id === ruleId)?.nextCharges[0]?.id;
  expect(chargeId).toBeTruthy();

  const accountId = await createAccount(page, `Conta da divergência ${ruleName}`);
  const groceries = await findCategoryId(page, 'Supermercado');
  const description = `Cobrança de ${ruleName}`;
  const expense = await page.request.post('/api/v1/finance/transactions/expense', {
    data: {
      accountId,
      categoryId: groceries,
      amount: '60.00',
      currency: 'EUR',
      date: TODAY,
      description,
      idempotencyKey: `div-${Date.now()}`,
    },
  });
  expect(expense.ok(), `expense: ${expense.status()} ${await expense.text()}`).toBeTruthy();
  const transactions = (await (await page.request.get('/api/v1/finance/transactions?limit=100')).json()) as {
    items: { id: string; description: string }[];
  };
  const transactionId = transactions.items.find((t) => t.description === description)?.id;
  expect(transactionId).toBeTruthy();

  const matched = await page.request.post(`/api/v1/finance/recurring/charges/${chargeId}/match`, { data: { transactionId } });
  expect(matched.ok()).toBeTruthy();
}

test('uma divergência mostra a evidência, aceita um motivo e o servidor devolve-o guardado', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await seedDivergence(page, 'Assinatura sintética');

  await goToScreen(page, 'Precisa de atenção');
  const item = itemFor(page, 'Assinatura sintética');
  await expect(item.getByText('Divergência', { exact: true })).toBeVisible();

  await item.getByRole('button', { name: 'Ver evidência', exact: true }).click();
  await expect(item.getByRole('button', { name: 'Esconder evidência', exact: true })).toBeVisible();
  await expect(item.getByRole('cell', { name: 'Esperado', exact: true })).toBeVisible();
  await expect(item.getByRole('row').filter({ hasText: 'Esperado' })).toContainText(/30,00\s*€/);
  await expect(item.getByRole('row').filter({ hasText: 'Real' })).toContainText(/60,00\s*€/);
  await expect(item.getByRole('row').filter({ hasText: 'Diferença' })).toContainText(/30,00\s*€/);
  await item.getByRole('button', { name: 'Esconder evidência', exact: true }).click();
  await expect(item.getByRole('cell', { name: 'Esperado', exact: true })).toHaveCount(0);

  // The reason form: a reason is required before saving; the note is optional for the listed reasons.
  const save = item.getByRole('button', { name: 'Guardar motivo', exact: true });
  await expect(save).toBeDisabled();
  await item.getByLabel('Qual é o motivo?', { exact: true }).selectOption('HIGHER_CONSUMPTION');
  await item.getByLabel(/^Explicação/).fill('Consumo sintético acima do habitual');
  const [answerResponse] = await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/inbox\/[^/]+\/answer$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    save.click(),
  ]);
  // A reason other than «Não sei» resolves the discrepancy, so the server answers RESOLVED with the reason kept,
  // and the item leaves the list instead of showing the «Motivo guardado» line.
  expect(await answerResponse.json()).toMatchObject({ answer: 'HIGHER_CONSUMPTION', status: 'RESOLVED' });
  await expect(itemFor(page, 'Assinatura sintética')).toHaveCount(0);
});

test('quem só pode ler vê a evidência de uma divergência, sem o formulário de motivo nem as ações', async ({ page }) => {
  // UI-only check: the server still refuses writes (ADR-0020). Only the readOnly flag of the real /auth/me answer changes.
  await loginAs(page, ACCOUNT);
  await seedDivergence(page, 'Assinatura de leitura');
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
  await page.goto('/');
  await goToScreen(page, 'Precisa de atenção');
  const item = itemFor(page, 'Assinatura de leitura');
  await expect(item.getByText('Divergência', { exact: true })).toBeVisible();
  await item.getByRole('button', { name: 'Ver evidência', exact: true }).click();
  await expect(item.getByRole('row').filter({ hasText: 'Real' })).toContainText(/60,00\s*€/);
  await expect(item.getByLabel('Qual é o motivo?', { exact: true })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Guardar motivo', exact: true })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Resolvido', exact: true })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Adiar 7 dias', exact: true })).toHaveCount(0);
  await expect(item.getByRole('button', { name: 'Ignorar', exact: true })).toHaveCount(0);
});

test('«Carregar mais» traz a página seguinte quando a fila tem mais de 50 itens', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  // 51 benefit cards, each with a balance that expires in 5 days: 51 validity items, past the 50 of a page.
  // The idempotency keys must be new on every run: the development database keeps earlier runs' top-ups.
  const runId = Date.now();
  for (let i = 1; i <= 51; i += 1) {
    const name = `Cartão em lote ${String(i).padStart(2, '0')}`;
    const created = await page.request.post('/api/v1/finance/benefit-cards', {
      data: { name, currency: 'EUR', country: 'PT', openingBalance: '0.00', openingBalanceDate: daysFromToday(-30) },
    });
    expect(created.ok()).toBeTruthy();
    const { id } = (await created.json()) as { id: string };
    const topUp = await page.request.post(`/api/v1/finance/benefit-cards/${id}/top-ups`, {
      data: { amount: '5.00', date: daysFromToday(-1), validUntil: daysFromToday(5), idempotencyKey: `lote-${runId}-${i}` },
    });
    expect(topUp.ok(), `top-up: ${topUp.status()} ${await topUp.text()}`).toBeTruthy();
  }
  await goToScreen(page, 'Precisa de atenção');
  await runChecks(page);

  // Earlier tests of this file may leave open items too: the total of open items is read from the server.
  const total = ((await (await page.request.get('/api/v1/finance/inbox?limit=200')).json()) as { items: unknown[] }).items.length;
  expect(total).toBeGreaterThan(50);

  const button = page.getByRole('button', { name: 'Carregar mais', exact: true });
  await expect(button).toBeVisible();
  await expect(page.locator('article.card')).toHaveCount(50);
  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/v1/finance/inbox?cursor=') && r.ok()), button.click()]);
  await expect(page.locator('article.card')).toHaveCount(total);
  await expect(button).toHaveCount(0);
});

// Not covered here: the discrepancy created by the server's own checks (only by a charge matched to an
// expense, as the seed does) and the answer kinds that need a note («Outro motivo»).
// A discrepancy comes from the bill analysis of a real variance, and a second page needs more items
// than these tests create. Both are open items for the screen, not claimed as covered.

test('uma resposta a um grupo de divergências aplica-se a todos os alertas semelhantes, de uma vez', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  const contractId = await seedContract(page);
  await seedDivergence(page, 'Grupo sintético A', contractId);
  await seedDivergence(page, 'Grupo sintético B', contractId);

  await goToScreen(page, 'Precisa de atenção');
  const first = itemFor(page, 'Grupo sintético A');
  const second = itemFor(page, 'Grupo sintético B');
  await expect(first.getByText('Divergência', { exact: true })).toBeVisible();
  await expect(second.getByText('Divergência', { exact: true })).toBeVisible();

  // The evidence names the supplier and the contract that form the group.
  await first.getByRole('button', { name: 'Ver evidência', exact: true }).click();
  await expect(first.getByRole('row').filter({ hasText: 'Fornecedor do grupo da atenção' })).toBeVisible();
  await expect(first.getByRole('row').filter({ hasText: 'Contrato do grupo sintético' })).toBeVisible();
  // Only the item the person answers offers the group choice; the other alert is answered with it.
  await first.getByLabel('Qual é o motivo?', { exact: true }).selectOption('HIGHER_CONSUMPTION');
  await first.getByRole('checkbox', { name: /^Aplicar também aos outros 2 alertas semelhantes$/ }).check();
  const [answerResponse] = await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/finance\/inbox\/[^/]+\/answer$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    first.getByRole('button', { name: 'Guardar motivo', exact: true }).click(),
  ]);
  expect(await answerResponse.json()).toMatchObject({ answer: 'HIGHER_CONSUMPTION', status: 'RESOLVED' });
  await expect(itemFor(page, 'Grupo sintético A')).toHaveCount(0);
  await expect(itemFor(page, 'Grupo sintético B')).toHaveCount(0);
  // The group answer must be saved on the server, not only removed from the screen: reload and check again.
  await page.goto('/');
  await goToScreen(page, 'Precisa de atenção');
  await expect(itemFor(page, 'Grupo sintético B')).toHaveCount(0);
  await expect(itemFor(page, 'Grupo sintético A')).toHaveCount(0);
});
