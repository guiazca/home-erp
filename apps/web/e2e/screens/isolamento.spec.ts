import type { Locator, Page } from '@playwright/test';
import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { createAccount, findCategoryId, recordExpense, setBudgetLimit, TODAY } from './seed.helper';

// Isolation between households, screen by screen (senior review L08-04). One household owns a marked
// record in every area; each test first proves that its owner sees it on the screen, and then that a
// second household, on the same screen, gets its own empty state and no trace of the record.
// Movements are covered in jornada.spec.ts. Synthetic data only.

const APP_URL = process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}`;
test.use({ baseURL: APP_URL });
test.describe.configure({ mode: 'serial' });

const OWNER = {
  name: 'Titular da casa A',
  household: 'Casa A sintética',
  email: 'isolamento.a.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};
const STRANGER = {
  name: 'Titular da casa B',
  household: 'Casa B sintética',
  email: 'isolamento.b.teste@example.com',
  password: 'palavra-passe-dummy-456',
};

/** In the name of every record of household A that has one. */
const MARK = 'Reservado A';
/** The only expense and the only limit of household A: amounts no empty screen shows. */
const SPENT = { api: '87.65', shown: /87,65/ };
const LIMIT = { api: '432.10', shown: /432,10/ };
const DOCUMENT = 'FT RESERVADO/1';

async function post(page: Page, path: string, data: object): Promise<{ id: string }> {
  const response = await page.request.post(`/api/v1${path}`, { data });
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return (await response.json()) as { id: string };
}

async function seedOwner(page: Page): Promise<void> {
  const accountId = await createAccount(page, `Conta ${MARK}`);
  const groceries = await findCategoryId(page, 'Supermercado');
  await recordExpense(page, { accountId, categoryId: groceries, amount: SPENT.api, description: `Despesa ${MARK}` });
  await setBudgetLimit(page, groceries, LIMIT.api);
  await post(page, '/people', { displayName: `Pessoa ${MARK}` });
  await post(page, '/finance/providers', { name: `Fornecedor ${MARK}`, serviceType: 'electricity', country: 'PT' });
  await post(page, '/finance/investments/portfolios', { name: `Carteira ${MARK}` });
  await post(page, '/finance/categorization/rules', { pattern: MARK, categoryId: groceries });
  await post(page, '/finance/recurring', {
    name: `Recorrência ${MARK}`,
    frequency: 'MONTHLY',
    dayOfMonth: Number(TODAY.slice(8)),
    currency: 'EUR',
    startDate: TODAY,
    expectedAmount: '30.00',
  });
  await post(page, '/finance/documents/inbox/qr', {
    raw:
      `A:999999990*B:999999990*C:PT*D:FT*E:N*F:20261201*G:${DOCUMENT}*H:RESERVADO-0001*` +
      'I1:PT*I7:80.00*I8:20.00*N:20.00*O:100.00*Q:kLp0*R:9999',
  });
}

interface Area {
  name: string;
  path: string;
  /** The record of household A, as its owner sees it. */
  record: (page: Page) => Locator;
  /** What household B sees once its own answer has arrived: without it, «not there» could be «not loaded yet». */
  own: (page: Page) => Locator;
}

const text = (content: string) => (page: Page) => page.getByText(content, { exact: true });
const main = (page: Page) => page.getByRole('main');
const containing = (content: string | RegExp) => (page: Page) => main(page).getByText(content).first();
const accountOption = (label: string) => (page: Page) => page.getByRole('option', { name: label }).first();

const AREAS: Area[] = [
  { name: 'Documentos por rever', path: '/documentos', record: containing(DOCUMENT), own: text('Nenhum documento por rever.') },
  { name: 'Família', path: '/familia', record: containing(`Pessoa ${MARK}`), own: containing(STRANGER.name) },
  { name: 'Contas de serviços', path: '/servicos', record: accountOption(`Fornecedor ${MARK}`), own: text('Ainda não há fornecedores.') },
  { name: 'Investimentos', path: '/investimentos', record: containing(`Carteira ${MARK}`), own: text('Ainda não há carteiras.') },
  { name: 'Importar extrato', path: '/importar', record: accountOption(`Conta ${MARK}`), own: accountOption('Conta própria de B') },
  { name: 'Orçamento', path: '/orcamento', record: containing(LIMIT.shown), own: text('Sem limites nem despesas neste mês.') },
  { name: 'Recorrências', path: '/recorrencias', record: containing(`Recorrência ${MARK}`), own: text('Ainda não há recorrências.') },
  { name: 'Relatório mensal', path: '/relatorio', record: containing(SPENT.shown), own: text('Sem movimentos neste mês.') },
  { name: 'Relatório anual', path: '/relatorio-anual', record: containing(SPENT.shown), own: text('Sem movimentos neste ano.') },
  { name: 'Regras', path: '/regras', record: containing(MARK), own: text('Ainda não há regras.') },
  { name: 'O meu perfil', path: '/perfil', record: text(OWNER.email), own: text(STRANGER.email) },
];

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('prepara as duas casas', async ({ page, browser }) => {
  await registerAccount(page, OWNER);
  await seedOwner(page);
  const other = await browser.newContext({ baseURL: APP_URL });
  try {
    const strangerPage = await other.newPage();
    await registerAccount(strangerPage, STRANGER);
    await createAccount(strangerPage, 'Conta própria de B');
  } finally {
    await other.close();
  }
});

for (const area of AREAS) {
  test(`${area.name}: outra casa não vê o que é desta`, async ({ page, browser }) => {
    await loginAs(page, OWNER);
    await page.goto(area.path);
    await expect(area.record(page)).toBeAttached();

    const other = await browser.newContext({ baseURL: APP_URL });
    try {
      const strangerPage = await other.newPage();
      await loginAs(strangerPage, STRANGER);
      await strangerPage.goto(area.path);
      await expect(area.own(strangerPage)).toBeAttached();
      await expect(area.record(strangerPage)).toHaveCount(0);
      // Nothing of household A anywhere on the page, whatever the element.
      await expect(strangerPage.locator('body')).not.toContainText(MARK);
    } finally {
      await other.close();
    }
  });
}
