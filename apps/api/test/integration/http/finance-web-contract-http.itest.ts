import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { householdToday } from '../../../src/shared/household-today';
import { newId } from '../../../src/shared/id';
import { conforms, newFindings, type Findings } from '../contract/conforms';
import { readWebCalls, type WebProgram } from '../contract/web-calls';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * FIN-058: the web types of the finance module are written by hand. This test calls every finance
 * route the web reads, on the real application, and compares each answer with the type the web gives
 * it, read from the web sources by the TypeScript compiler (../contract). It fails when
 *
 *  - a declared field is missing or has another kind of value (number, string, null, literal);
 *  - the API sends a field the web does not declare and it is not listed in NOT_READ;
 *  - a declared field never arrives with a value and it is not listed in NOT_SAMPLED, so that an
 *    empty list or a null cannot pass for a check;
 *  - the web reads a route this test does not call, so a new call has to be added here.
 *
 * Both lists are exact: an entry that is no longer true fails too. Only answers are compared, not
 * request bodies. Synthetic data.
 */

/** Fields the API sends that the web type does not declare, so the web does not read them. */
const NOT_READ: Record<string, string> = {
  'GET /finance/accounts': '[].sortOrder',
  'GET /finance/benefit-cards/:id/movements': '.cardId .currency .movements[].provenance',
  'GET /finance/benefit-cards/report': '.cards[].holderPersonId .topUps[].cardId',
  'GET /finance/bills/:id': '.providerId',
  'GET /finance/bills/:id/audit':
    '.billId .contractId .findings[].actual .findings[].expected .findings[].severity .payments[].refundsBeyondBills .payments[].unallocated .settlement .toleranceAmount',
  'GET /finance/bills/:id/variance': '.current.lines .previous.lines',
  'GET /finance/bills/consumption/:id': '.years[].currency',
  'GET /finance/bills/history/:id':
    '[].consumptionCharge [].dailyAmount [].dailyConsumption [].periodDays [].readingKind [].taxAmount [].unitPriceNet',
  'GET /finance/bills/list/:id':
    '.items[].consumptionCharge .items[].dailyAmount .items[].dailyConsumption .items[].periodDays .items[].readingKind .items[].taxAmount .items[].unitPriceNet',
  'GET /finance/calendar': '.events[].accountId .events[].contractId .events[].inPlan',
  'GET /finance/calendar/alerts': '.items[].source .items[].status .today',
  'GET /finance/calendar/events/:id': '.id',
  'GET /finance/calendar/projection': '.from .to .today .totals',
  'GET /finance/cards': '[].issuerCountry',
  'GET /finance/contracts': '[].notes',
  'GET /finance/contracts/:id/debits/:id/audit':
    '.contractId .findings[].actual .findings[].expected .findings[].severity .toleranceAmount',
  'GET /finance/dashboard/summary': '.accounts[].sortOrder',
  'GET /finance/documents/inbox':
    '.items[].atcud .items[].customerNif .items[].documentStatus .items[].source .items[].status .items[].totalTaxes',
  'GET /finance/imports/:id/preview': '.account.id .account.name .batchId .status',
  'GET /finance/investments/assets': '[].createdAt [].householdId [].updatedAt',
  'GET /finance/investments/portfolios': '[].createdAt [].householdId [].institutionId [].updatedAt',
  'GET /finance/providers': '[].billCount [].contractCount [].isActive [].notes',
  'GET /finance/refunds/candidates': '.credit',
  'GET /finance/reports/annual': '.months .previousYear',
  'GET /finance/reports/balances': '.benefits.accounts .netWorth',
  'GET /finance/transfers/candidates':
    '.candidates[].credit.cardStatementId .candidates[].credit.inPeriod .candidates[].credit.isCardAccount .candidates[].debit.cardStatementId .candidates[].debit.inPeriod .candidates[].debit.isCardAccount',
  'POST /finance/bills/:id/audit':
    '.billId .contractId .findings[].actual .findings[].expected .findings[].severity .payments[].refundsBeyondBills .payments[].unallocated .settlement .toleranceAmount',
  'POST /finance/categories': '.color .icon .isArchived .sortOrder',
  'POST /finance/contracts/:id/debits/:id/audit':
    '.contractId .findings[].actual .findings[].expected .findings[].severity .toleranceAmount',
  'POST /finance/imports':
    '.detectedBank .headers .records[].cardCredit .records[].currency .records[].declarationRequired .records[].duplicateOfId .records[].externalId .records[].linkCandidate .records[].recordedCardPayment .records[].suggestedCategoryName .summary',
  'POST /finance/providers': '.createdAt .householdId .isActive .notes .updatedAt',
  'POST /finance/transactions/card-refund': '.cardStatementId .id .replayed',
};

/** Declared fields no answer here carried with a value: their kind is not verified by this test. */
const NOT_SAMPLED: Record<string, string> = {
  'GET /finance/benefit-cards': '.cards[].notes',
  'GET /finance/bills/:id/audit': '.alerts',
  'GET /finance/bills/consumption/:id': '.comparisons[].reason',
  'GET /finance/calendar': '.events[].paidWithBenefit',
  'GET /finance/cards': '[].institutionName',
  'GET /finance/cards/:id/unassigned-movements': '.nextCursor',
  'GET /finance/contracts/:id/debits/:id/audit': '.alerts .billed .payments[].debitTotal',
  'GET /finance/imports/:id/confirmation': '.error',
  'GET /finance/imports/:id/preview':
    '.records[].cardCredit .records[].destination.refusal .records[].destination.transaction .records[].duplicateOfId .records[].duplicateReason.params .records[].externalId .records[].recordedCardPayment',
  'GET /finance/inbox': '.items[].answer .items[].answeredAt .items[].evidence.deltaPercent',
  'GET /finance/transactions/:id/refunds': '.links[].note',
  'GET /finance/transfers/candidates': '.analysisNote .candidates[].cardPayment .candidates[].impliedRate',
  'POST /finance/contracts/:id/debits/:id/audit': '.billed .payments[].debitTotal',
  'POST /finance/imports': '.records[].duplicateReason.params .skippedLines[].reason.params',
};

let t: TestApp;
let s: Session;
let web: WebProgram;
const samples = new Map<string, unknown[]>();
const failures: string[] = [];

/** One real call; the answer is kept under the route as the web writes it. */
async function call(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object, route?: string) {
  const request = t.http()[method](`/api/v1${path}`).set('Cookie', s.cookie);
  const res = await (body ? request.send(body) : request);
  if (res.status >= 300) {
    failures.push(`${method.toUpperCase()} ${path} -> ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
    return {} as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  if (route) samples.set(route, [...(samples.get(route) ?? []), res.body]);
  return res.body as any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const F = (path: string) => `/finance/${path}`;
const get = (path: string, route = path.split('?')[0]!) => call('get', F(path), undefined, `GET /finance/${route}`);
const post = (path: string, body: object, route?: string) => call('post', F(path), body, route && `POST /finance/${route}`);

/** The day the data is written around: charges, statements and alerts must not depend on the day the test runs. */
const NOW = new Date('2026-03-18T12:00:00Z');

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  web = readWebCalls();
  t = await startApp();
  await openRegistration(t.prisma);
  s = await signUp(t, 'Contrato Web');
  await seed();
}, 180_000);

afterAll(async () => {
  await t?.close();
  vi.useRealTimers();
});

async function seed() {
  const day = async (offset: number) =>
    new Date((await householdToday(t.prisma, s.householdId)).getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const today = await day(0);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const person = await call('post', '/people', { displayName: 'Titular sintético' });

  const main = await post('categories', { name: 'Casa sintética', type: 'EXPENSE' }, 'categories');
  const category = await post('categories', { name: 'Energia sintética', type: 'EXPENSE', parentId: main.id }, 'categories');
  const other = await post('categories', { name: 'Mercado sintético', type: 'EXPENSE', parentId: main.id }, 'categories');
  const salaryMain = await post('categories', { name: 'Rendimentos sintéticos', type: 'INCOME' });
  const salary = await post('categories', { name: 'Salário sintético', type: 'INCOME', parentId: salaryMain.id });

  const account = async (name: string, currency: string, extra: object = {}) =>
    post('accounts', {
      name,
      kind: 'ASSET',
      type: 'CHECKING',
      currency,
      openingBalance: '5000.00',
      openingBalanceDate: '2025-01-01',
      ...extra,
    });
  const bank = await account('Conta principal', 'EUR', {
    holderPersonId: person.id,
    institutionName: 'Banco Fictício',
    country: 'PT',
    notes: 'Sintética',
  });
  const savings = await account('Poupança', 'EUR');
  const reais = await account('Conta em reais', 'BRL', { country: 'BR' });

  const key = () => randomUUID();
  const expense = (accountId: string, amount: string, date: string, description: string, extra: object = {}) =>
    post('transactions/expense', {
      idempotencyKey: key(),
      accountId,
      categoryId: category.id,
      amount,
      currency: 'EUR',
      date,
      description,
      merchantName: 'Loja Sintética',
      ...extra,
    });
  const income = (accountId: string, amount: string, date: string, description: string) =>
    post('transactions/income', {
      idempotencyKey: key(),
      accountId,
      categoryId: salary.id,
      amount,
      currency: 'EUR',
      date,
      description,
    });

  // Cards: statements, instalments, payments, refunds and movements without a statement.
  const card = await post('cards', {
    name: 'Cartão sintético',
    currency: 'EUR',
    closingDay: 10,
    dueDay: 20,
    lastFour: '1234',
    creditLimit: '2000.00',
    paymentAccountId: bank.id,
    holderPersonId: person.id,
  });
  const cards = await get('cards');
  const cardAccount = cards[0].accountId as string;
  await post('transactions/installment-purchase', {
    idempotencyKey: key(),
    cardId: card.id,
    categoryId: category.id,
    totalAmount: '300.00',
    installmentCount: 3,
    currency: 'EUR',
    purchaseDate: await day(-40),
    description: 'Compra parcelada sintética',
  });
  const onCard = await expense(cardAccount, '80.00', await day(-35), 'Compra no cartão');
  await expense(cardAccount, '15.00', await day(-1), 'Compra no cartão sem fatura');
  await get(`cards/${card.id}/statements`, 'cards/:id/statements');
  await get(
    `transactions/card-payment-candidates?fromAccountId=${bank.id}&amount=50.00&date=${today}`,
    'transactions/card-payment-candidates',
  );
  await expense(bank.id, '50.00', await day(-2), 'Pagamento do cartão sintético');
  await get(
    `transactions/card-payment-candidates?fromAccountId=${bank.id}&amount=50.00&date=${today}`,
    'transactions/card-payment-candidates',
  );
  await post(
    'transactions/card-refund',
    {
      idempotencyKey: key(),
      cardId: card.id,
      amount: '5.00',
      date: today,
      description: 'Devolução',
      purchaseTransactionId: onCard.id,
      categoryId: salary.id,
    },
    'transactions/card-refund',
  );
  await get(`cards/${card.id}/unassigned-movements`, 'cards/:id/unassigned-movements');

  // Bank movements, refunds, transfers.
  const bought = await expense(bank.id, '120.00', await day(-20), 'Compra devolvida');
  await call('patch', F(`transactions/${bought.id}/responsible`), { personId: person.id });
  const back = await income(bank.id, '20.00', await day(-10), 'Devolução da compra');
  await get(`refunds/candidates?creditId=${back.id}`);
  await post('refunds/links', { creditTransactionId: back.id, allocations: [{ expenseTransactionId: bought.id, amount: '10.00' }] });
  await get(`transactions/${bought.id}/refunds`, 'transactions/:id/refunds');
  await get(`transactions/${back.id}/refunds`, 'transactions/:id/refunds');
  await income(bank.id, '2500.00', await day(-25), 'Ordenado sintético');
  await post('transactions/transfer', {
    idempotencyKey: key(),
    fromAccountId: bank.id,
    toAccountId: reais.id,
    amount: '100.00',
    currency: 'EUR',
    receivedAmount: '600.00',
    receivedCurrency: 'BRL',
    exchangeRate: '6.000000',
    date: await day(-5),
    description: 'Câmbio sintético',
  });
  await expense(bank.id, '42.00', await day(-4), 'Para a poupança');
  await income(savings.id, '42.00', await day(-4), 'Da conta principal');
  await get('transfers/candidates');

  // A link that was undone keeps its history.
  const detail = await get(`transactions/${back.id}/refunds`, 'transactions/:id/refunds');
  await post(`refunds/links/${detail.links?.[0]?.id}/unlink`, { reason: 'Engano sintético' });
  await get(`transactions/${back.id}/refunds`, 'transactions/:id/refunds');

  // Two legs in different currencies: a candidate with an implied rate.
  await expense(bank.id, '60.00', await day(-8), 'Envio para o Brasil');
  await post('transactions/income', {
    idempotencyKey: key(),
    accountId: reais.id,
    categoryId: salary.id,
    amount: '360.00',
    currency: 'BRL',
    date: await day(-8),
    description: 'Recebido no Brasil',
  });
  await get('transfers/candidates');

  // Rules.
  const recategorised = await expense(bank.id, '9.00', await day(-3), 'Padaria Central');
  await expense(bank.id, '9.50', await day(-6), 'Padaria Central');
  await call('patch', F(`transactions/${recategorised.id}/category`), { categoryId: other.id });
  await get(`transactions/${recategorised.id}/rule-proposal`, 'transactions/:id/rule-proposal');
  await post('categorization/rules', { name: 'Padaria', matchType: 'CONTAINS', pattern: 'Padaria', categoryId: other.id });
  await get('categorization/rules');
  await call('patch', F(`transactions/${recategorised.id}/category`), { categoryId: category.id });
  await get(`transactions/${recategorised.id}/rule-proposal`, 'transactions/:id/rule-proposal');

  // Budgets.
  await call('put', F('budgets/limits'), { categoryId: category.id, month: `${month}-15`, currency: 'EUR', plannedAmount: '200.00' });
  await get(`budgets/status?month=${month}-15`);

  // Benefit cards.
  const benefit = await post('benefit-cards', {
    name: 'Refeição sintética',
    currency: 'EUR',
    country: 'PT',
    issuerName: 'Emissor',
    lastFour: '4321',
    holderPersonId: person.id,
    expectedTopUpAmount: '150.00',
    expectedTopUpDay: 5,
    openingBalance: '10.00',
    openingBalanceDate: await day(-60),
  });
  await expense(bank.id, '150.00', await day(-2), 'Carregamento refeição');
  await post(`benefit-cards/${benefit.id}/top-ups`, {
    idempotencyKey: key(),
    amount: '150.00',
    date: await day(-2),
    description: 'Carregamento',
    validUntil: await day(10),
  });
  await post(`benefit-cards/${benefit.id}/purchases/preview`, { amount: '18.00' }, 'benefit-cards/:id/purchases/preview');
  const lunch = await post(`benefit-cards/${benefit.id}/purchases`, {
    idempotencyKey: key(),
    amount: '30.00',
    date: await day(-1),
    description: 'Almoço sintético',
    categoryId: category.id,
    otherPayment: { accountId: bank.id, amount: '5.00' },
  });
  await post(`benefit-cards/${benefit.id}/purchases/${lunch.id}/reversals`, {
    idempotencyKey: key(),
    amount: '3.00',
    date: today,
  });
  await get(`benefit-cards/${benefit.id}/movements`, 'benefit-cards/:id/movements');
  await get(`benefit-cards/${benefit.id}/movements?limit=1`, 'benefit-cards/:id/movements');
  await get(`benefit-cards/${benefit.id}/payment-accounts`, 'benefit-cards/:id/payment-accounts');
  await get(`benefit-cards/${benefit.id}/top-up-matches`, 'benefit-cards/:id/top-up-matches');
  await get('benefit-cards');
  await get(`benefit-cards/report?month=${month}-15`);

  // Recurring charges.
  const recurring = await post('recurring', {
    name: 'Renda sintética',
    categoryId: category.id,
    accountId: bank.id,
    expectedAmount: '500.00',
    currency: 'EUR',
    frequency: 'MONTHLY',
    dayOfMonth: 5,
    startDate: await day(-70),
    endDate: await day(300),
    responsiblePersonId: person.id,
  });
  const rules = await get('recurring');
  const charge = rules[0]?.nextCharges?.[0];
  await post(`recurring/charges/${charge?.id}/dismiss`, { reason: 'Motivo sintético' });
  const again = await get('recurring');
  await post(`recurring/charges/${again[0]?.nextCharges?.[0]?.id}/dismiss`, { reason: 'Outro motivo' });
  await get(`recurring/${recurring.id}/dismissed-charges?limit=1`, 'recurring/:id/dismissed-charges');
  await get(`recurring/${recurring.id}/dismissed-charges`, 'recurring/:id/dismissed-charges');
  await get(
    `recurring/end-preview?frequency=MONTHLY&startDate=${await day(-70)}&endDate=${await day(30)}&expectedAmount=500.00&currency=EUR&dayOfMonth=5&billingTiming=ADVANCE`,
  );
  await get(
    `recurring/end-preview?frequency=MONTHLY&startDate=${await day(-70)}&endDate=${await day(12)}&expectedAmount=500.00&currency=EUR&billingTiming=ARREARS`,
  );

  // Providers, contracts, bills.
  const provider = await post(
    'providers',
    { name: 'Fornecedor sintético', serviceType: 'electricity', country: 'PT', notes: 'Sintético' },
    'providers',
  );
  const contract = await post('contracts', {
    providerId: provider.id,
    name: 'Eletricidade',
    categoryId: category.id,
    holderPersonId: person.id,
    responsiblePersonId: person.id,
    priceType: 'FIXED',
    contractedAmount: '60.00',
    discountAmount: '5.00',
    toleranceAmount: '1.00',
    currency: 'EUR',
    frequency: 'MONTHLY',
    startDate: '2026-01-01',
    endDate: await day(200),
    lockInMonths: 24,
    noticePeriodDays: 30,
    documentUrl: 'https://example.test/contrato',
    promoEndsOn: await day(20),
    customerRef: 'CLIENTE-000123',
  });
  await call('patch', F(`contracts/${contract.id}`), { contractedAmount: '65.00', priceEffectiveFrom: today });
  const bill = async (start: string, end: string, total: string, consumption: string, contractId?: string) =>
    post('bills', {
      providerId: provider.id,
      contractId,
      billNumber: `FT-${start}`,
      periodStart: start,
      periodEnd: end,
      issueDate: end,
      dueDate: await day(5),
      totalAmount: total,
      currency: 'EUR',
      consumption,
      consumptionUnit: 'kWh',
      previousReading: '1000',
      currentReading: '1100',
      readingKind: 'ACTUAL',
      lines: [
        { description: 'Consumo', lineType: 'ENERGY', amount: '50.00' },
        { description: 'Impostos', lineType: 'TAX', amount: '10.00' },
      ],
    });
  await bill('2025-01-01', '2025-01-31', '55.00', '90', contract.id);
  const first = await bill('2026-01-01', '2026-01-31', '60.00', '100', contract.id);
  const second = await bill('2026-02-01', '2026-02-28', '75.00', '130', contract.id);
  await call('patch', F(`providers/${provider.id}`), { notes: 'Sintético, revisto' });
  await post('recurring', {
    name: 'Cobrança do contrato',
    contractId: contract.id,
    categoryId: category.id,
    accountId: bank.id,
    expectedAmount: '65.00',
    currency: 'EUR',
    frequency: 'MONTHLY',
    dayOfMonth: 28,
    startDate: today,
  });
  await get('recurring');
  await get('providers');
  await get('contracts');
  await get(`contracts/${contract.id}/bills?limit=1`, 'contracts/:id/bills');
  await get(`contracts/${contract.id}/history?limit=1`, 'contracts/:id/history');
  await get(`providers/${provider.id}/history?limit=1`, 'providers/:id/history');
  await get(`contracts/${contract.id}/bills`, 'contracts/:id/bills');
  await get(`contracts/${contract.id}/history`, 'contracts/:id/history');
  await get(`providers/${provider.id}/history`, 'providers/:id/history');
  await get(`bills/history/${provider.id}`, 'bills/history/:id');
  await get(`bills/list/${provider.id}`, 'bills/list/:id');
  await get(`bills/list/${provider.id}?limit=1`, 'bills/list/:id');
  await get(`bills/consumption/${provider.id}`, 'bills/consumption/:id');
  await get(`bills/${second.id}`, 'bills/:id');
  await get(`bills/${second.id}/variance`, 'bills/:id/variance');
  await get(`bills/${second.id}/variance?previousBillId=${first.id}`, 'bills/:id/variance');
  const debit = await expense(bank.id, '75.00', await day(-1), 'Débito eletricidade');
  await post(`bills/${second.id}/payments`, { transactionId: debit.id });
  const returned = await income(bank.id, '8.00', today, 'Acerto eletricidade');
  await post('refunds/links', { creditTransactionId: returned.id, allocations: [{ expenseTransactionId: debit.id, amount: '8.00' }] });
  await get(`bills/${second.id}/settlement`, 'bills/:id/settlement');
  const adjustment = await post(`bills/${second.id}/adjustments`, { kind: 'REDUCTION', amount: '4.00', note: 'Desconto' });
  await post(`bills/${second.id}/adjustments/${adjustment.id}/revoke`, { reason: 'Engano sintético' });
  await post(`bills/${second.id}/adjustments`, { kind: 'REDUCTION', amount: '2.00' });
  await get(`bills/${second.id}/settlement`, 'bills/:id/settlement');
  await get(`bills/history/${provider.id}`, 'bills/history/:id');
  await get(`bills/${second.id}/audit`, 'bills/:id/audit');
  await post(`bills/${second.id}/audit`, {}, 'bills/:id/audit');
  const loose = await expense(bank.id, '90.00', today, 'Débito sem fatura');
  await get(`contracts/${contract.id}/debits/${loose.id}/audit`, 'contracts/:id/debits/:id/audit');
  await post(`contracts/${contract.id}/debits/${loose.id}/audit`, {}, 'contracts/:id/debits/:id/audit');

  // Calendar.
  const event = await post(
    'calendar/events',
    {
      title: 'Seguro sintético',
      kind: 'INSURANCE',
      startDate: await day(3),
      frequency: 'MONTHLY',
      endDate: await day(100),
      amount: '30.00',
      currency: 'EUR',
      description: 'Sintético',
      personId: person.id,
      idempotencyKey: key(),
    },
    'calendar/events',
  );
  await get(`calendar/events/${event.id}`, 'calendar/events/:id');
  await get(`calendar?from=${month}-01&to=${await day(60)}`, 'calendar');
  await get(`calendar/projection?from=${month}-01&to=${await day(300)}`);
  await get('calendar/fiscal-catalogue');
  await get('calendar/alerts');

  // Rates and reports.
  await post('exchange-rates', {
    fromCurrency: 'BRL',
    toCurrency: 'EUR',
    rate: '0.17',
    referenceDate: await day(-30),
    source: 'MANUAL',
    note: 'Sintética',
  });
  await post('exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.18', referenceDate: await day(-20), source: 'MANUAL' });
  await get('exchange-rates');
  await get('exchange-rates?limit=1', 'exchange-rates');
  await call('post', F('transactions/expense'), {
    idempotencyKey: key(),
    accountId: reais.id,
    categoryId: category.id,
    amount: '50.00',
    currency: 'BRL',
    date: await day(-3),
    description: 'Compra em reais',
  });
  const dollars = await account('Conta em dólares', 'USD');
  await call('post', F('transactions/expense'), {
    idempotencyKey: key(),
    accountId: dollars.id,
    categoryId: category.id,
    amount: '7.00',
    currency: 'USD',
    date: await day(-3),
    description: 'Compra sem taxa',
  });
  await expense(bank.id, '33.00', `${Number(year) - 1}-06-10`, 'Ano anterior');
  await get(`reports/monthly?month=${month}-15`);
  await get('reports/balances');
  await get(`reports/annual?year=${year}`);
  await get('dashboard/summary');

  // Imports.
  const mapping = { date: 'data', description: 'descricao', amount: 'valor', dateFormat: 'ISO', decimalSeparator: '.' };
  const csv = `data,descricao,valor\n${await day(-3)},Padaria Central,-9.00\n${await day(-2)},Linha nova,-11.00\nmá,Sem data,-1.00\n`;
  const preview = await post('imports', { accountId: bank.id, filename: 'sintetico.csv', content: csv, mapping }, 'imports');
  const cardCsv = `data,descricao,valor\n${await day(-2)},Pagamento recebido,50.00\n`;
  await post('imports', { accountId: cardAccount, filename: 'cartao.csv', content: cardCsv, mapping }, 'imports');
  await get('imports');
  await get(`imports/${preview.batchId}/preview`, 'imports/:id/preview');
  const line = preview.records?.find((r: { description: string }) => r.description === 'Linha nova');
  await post(
    `imports/${preview.batchId}/confirm`,
    { selections: [{ recordId: line?.id, categoryId: category.id }] },
    'imports/:id/confirm',
  );
  await get(`imports/${preview.batchId}/confirmation`, 'imports/:id/confirmation');
  await get('imports?limit=1', 'imports');

  // Accounts, categories, transactions.
  await get('accounts');
  await get('categories/flat');
  await get('transactions');
  await get('transactions?limit=2', 'transactions');

  // Inbox.
  await post('inbox/run-checks', {});
  await get('inbox?status=ALL');
  await get('inbox?status=ALL&limit=1', 'inbox');
  const items = await get('inbox?status=OPEN', 'inbox');
  await call('patch', F(`inbox/${items.items?.[0]?.id}/snooze`), { until: await day(5) });
  await get('inbox?status=ALL', 'inbox');
  await get('imports');
  await get(`imports/${preview.batchId}/preview?limit=1`, 'imports/:id/preview');
  await get(`cards/${card.id}/unassigned-movements?limit=1`, 'cards/:id/unassigned-movements');

  // Documents.
  await post('documents/inbox/qr', {
    raw: `A:500000000*B:999999990*C:PT*D:FT*E:N*F:${today.replace(/-/g, '')}*G:FT A/1*H:ABCD-1*I1:PT*N:2.30*O:12.30*Q:abcd*R:0000`,
  });
  await post('documents/inbox/qr', {
    raw: `A:500000000*B:999999990*C:PT*D:FT*E:N*F:${today.replace(/-/g, '')}*G:FT A/2*H:ABCD-2*I1:PT*N:4.60*O:24.60*Q:efgh*R:0000`,
  });
  await get('documents/inbox?limit=1', 'documents/inbox');
  const docs = await get('documents/inbox');
  const doc = docs.items?.[0];
  if (doc) await get(`documents/inbox/${doc.id}/similar?accountId=${bank.id}`, 'documents/inbox/:id/similar');

  // Warranties: one product from an approved document, one written by hand.
  const pending = docs.items?.at(-1);
  await post(
    `documents/inbox/${pending?.id}/approve`,
    {
      accountId: bank.id,
      categoryId: category.id,
      currency: 'EUR',
      separateMovement: true,
      products: [{ name: 'Produto do documento', warranties: [] }],
    },
    'documents/inbox/:id/approve',
  );
  await post('warranties/products', {
    name: 'Produto sintético',
    brand: 'Marca fictícia',
    model: 'M1',
    storeName: 'Loja Fictícia',
    purchaseDate: '2026-06-01',
    deliveryDate: '2026-06-03',
    notes: 'Nota sintética',
    warranties: [{ kind: 'EXTENDED', startDate: '2026-06-01', endDate: '2030-06-01', notes: 'Apólice fictícia' }],
  });
  await get('warranties');

  // Investments.
  await t.prisma.institution
    .create({ data: { id: newId(), householdId: s.householdId, name: `Corretora ${newId().slice(-6)}`, country: 'PT' } })
    .catch((e) => failures.push(String(e)));
  const institutions = await get('investments/institutions');
  await post('investments/portfolios', { name: 'Carteira', institutionId: institutions[0]?.id, holderPersonId: person.id });
  await post('investments/assets', {
    assetClass: 'CDB',
    name: 'CDB sintético',
    issuer: 'Banco Fictício',
    maturityDate: '2028-01-01',
    indexer: 'CDI',
    rateNote: '100% CDI',
  });
  await post('investments/assets', { assetClass: 'ACAO', name: 'Ação sintética', code: 'SINT3' });
  await get('investments/portfolios');
  await get('investments/assets');
}

describe('the web types describe what the API answers (FIN-058)', () => {
  it('every finance answer the web reads fits its web type', () => {
    // Calls whose address is not written where they are made; a new one has to be named here.
    const named: Record<string, string> = {
      'GET BenefitImport.tsx ConfirmationStatus': 'GET /finance/imports/:id/confirmation',
      'GET ImportPage.tsx ConfirmationStatus': 'GET /finance/imports/:id/confirmation',
      'GET CalendarPage.tsx CalendarResponse': 'GET /finance/calendar',
      'GET ContractChecks.tsx AuditResult': 'GET /finance/bills/:id/audit',
      'POST ContractChecks.tsx AuditResult': 'POST /finance/bills/:id/audit',
    };
    const calls = [...web.calls];
    for (const d of web.dynamic) {
      const route = named[`${d.method} ${d.file.split('/').at(-1)} ${d.typeText}`];
      if (route) calls.push({ ...d, route });
    }
    // The bill audit panel also reads the audit of a debit without a bill.
    for (const c of [...calls])
      if (c.route.endsWith('/finance/bills/:id/audit'))
        calls.push({ ...c, route: c.route.replace('bills/:id/audit', 'contracts/:id/debits/:id/audit') });
    const report: string[] = [...failures.map((f) => `SEED ${f}`)];
    const extra: Record<string, Set<string>> = {};
    const unseen: Record<string, Set<string>> = {};
    const add = (into: Record<string, Set<string>>, route: string, paths: Iterable<string>) => {
      for (const path of paths) (into[route] ??= new Set()).add(path);
    };
    for (const d of web.dynamic)
      if (!named[`${d.method} ${d.file.split('/').at(-1)} ${d.typeText}`]) report.push(`DYNAMIC ${d.method} ${d.file} ${d.typeText}`);
    for (const route of new Set(calls.map((c) => c.route))) {
      if (!samples.has(route)) report.push(`NO SAMPLE ${route}`);
    }
    const done = new Set<string>();
    for (const c of calls) {
      const id = `${c.route} ${c.typeText}`;
      if (done.has(id)) continue;
      done.add(id);
      const found: Findings = newFindings();
      for (const body of samples.get(c.route) ?? []) conforms(web.checker, c.type, body, '', found);
      for (const e of found.errors) report.push(`ERROR ${id} ${e}`);
      add(extra, c.route, found.extra);
      add(
        unseen,
        c.route,
        [...found.declared].filter((p) => !found.seen.has(p)),
      );
    }
    const listed = (paths: Record<string, Set<string>>) =>
      Object.fromEntries(
        Object.entries(paths)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([route, set]) => [route, [...set].sort().join(' ')]),
      );
    expect(report).toEqual([]);
    expect(listed(extra)).toEqual(NOT_READ);
    expect(listed(unseen)).toEqual(NOT_SAMPLED);
  });
});
