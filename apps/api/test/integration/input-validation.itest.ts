/**
 * QA-001 DOM-011, FIN-007, FIN-008, FIN-009 and decision D8, against a real
 * PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalText } from './refusal-text';
import { BadRequestException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { BillAdjustmentsService } from '../../src/modules/finance/contracts/bill-adjustments.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions, refunds } = connect();
const bills = new BillsService(prisma);
const adjustments = new BillAdjustmentsService(prisma);
const audit = new ContractAuditService(prisma);
const recurring = new RecurringService(prisma);
const calendar = new CalendarService(prisma);
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const providers = new ProvidersService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const account = async (currency = 'EUR', openingBalance = '1000') =>
    (
      await accounts.create(h, {
        name: `Conta ${newId().slice(-8)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency,
        openingBalance,
        openingBalanceDate: day('2020-01-01'),
      })
    ).id;
  const bank = await account();
  const card = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const provider = (await providers.create(h, { name: `Fornecedor ${newId().slice(-8)}` })).id;
  const expense = (amount: string) =>
    transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-03-10'),
      description: `Despesa ${amount}`,
    });
  const plan = (extra: Partial<Parameters<typeof transactions.createInstallmentPurchase>[1]>) =>
    transactions.createInstallmentPurchase(h, {
      cardId: card,
      categoryId: H.expenseCategoryId,
      totalAmount: '100.00',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-03-10'),
      description: `Plano ${newId().slice(-8)}`,
      ...extra,
    });
  const bill = (totalAmount: string, extra: object = {}) =>
    bills.create(h, {
      providerId: provider,
      periodStart: day('2026-02-01'),
      periodEnd: day('2026-02-28'),
      issueDate: day('2026-03-01'),
      dueDate: day('2026-03-20'),
      totalAmount,
      currency: 'EUR',
      ...extra,
    });
  return { ...H, h, account, bank, card, provider, expense, plan, bill };
}

/** Rows a refused request must not leave behind. */
async function counts(householdId: string) {
  return {
    transactions: await prisma.transaction.count({ where: { householdId } }),
    plans: await prisma.installmentPlan.count({ where: { householdId } }),
    bills: await prisma.bill.count({ where: { householdId } }),
    rules: await prisma.recurringRule.count({ where: { householdId } }),
    events: await prisma.calendarEvent.count({ where: { householdId } }),
    accounts: await prisma.financialAccount.count({ where: { householdId } }),
  };
}

async function refused(householdId: string, attempt: () => Promise<unknown>, message?: RegExp) {
  const before = await counts(householdId);
  const error = await attempt().then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  if (message) expect(refusalText(error)).toMatch(message);
  expect(await counts(householdId)).toEqual(before);
}

describe('D8: more decimals than the currency has are refused, never rounded', () => {
  it('on movements', async () => {
    const w = await world('D8-MOV');
    await refused(w.h, () => w.expense('10.005'), /casas decimais/);
    await refused(
      w.h,
      () =>
        transactions.createIncome(w.h, {
          accountId: w.bank,
          categoryId: w.incomeCategoryId,
          amount: '0.000001',
          currency: 'EUR',
          date: day('2026-03-10'),
          description: 'r',
        }),
      /casas decimais/,
    );
    const other = await w.account();
    const transfer = {
      fromAccountId: w.bank,
      toAccountId: other,
      amount: '10',
      currency: 'EUR',
      date: day('2026-03-10'),
      description: 't',
    };
    await refused(w.h, () => transactions.createTransfer(w.h, { ...transfer, amount: '10.001' }), /casas decimais/);
    await refused(
      w.h,
      () => transactions.createTransfer(w.h, { ...transfer, feeAmount: '0.001', feeCategoryId: w.expenseCategoryId }),
      /casas decimais/,
    );
    const real = await w.account('BRL');
    await refused(
      w.h,
      () => transactions.createTransfer(w.h, { ...transfer, toAccountId: real, receivedAmount: '60.001', receivedCurrency: 'BRL' }),
      /casas decimais/,
    );
    await refused(
      w.h,
      () =>
        transactions.recordCardRefund(w.h, {
          cardId: w.card,
          categoryId: w.incomeCategoryId,
          amount: '1.001',
          date: day('2026-03-10'),
          description: 'd',
          idempotencyKey: newId(),
        }),
      /casas decimais/,
    );
    // Trailing zeros are not extra precision.
    await expect(w.expense('10.500000')).resolves.toBeTruthy();
  });

  it('keeps six decimals for exchange rates', async () => {
    const w = await world('D8-RATE');
    const real = await w.account('BRL');
    await expect(
      transactions.createTransfer(w.h, {
        fromAccountId: w.bank,
        toAccountId: real,
        amount: '10.00',
        currency: 'EUR',
        receivedAmount: '61.23',
        receivedCurrency: 'BRL',
        exchangeRate: '6.123456',
        date: day('2026-03-10'),
        description: 'cambio',
      }),
    ).resolves.toBeTruthy();
  });

  it('refuses a rate that does not turn the amount sent into the amount received (FIN-020)', async () => {
    const w = await world('FX-RATE');
    const real = await w.account('BRL');
    const send = (amount: string, receivedAmount: string, exchangeRate: string) =>
      transactions.createTransfer(w.h, {
        fromAccountId: w.bank,
        toAccountId: real,
        amount,
        currency: 'EUR',
        receivedAmount,
        receivedCurrency: 'BRL',
        exchangeRate,
        date: day('2026-03-10'),
        description: 'cambio',
      });
    await refused(w.h, () => send('100.00', '550.00', '9.99'), /taxa de câmbio/);
    await refused(w.h, () => send('100.00', '550.00', '5.51'), /taxa de câmbio/);
    await expect(send('100.00', '550.00', '5.5')).resolves.toBeTruthy();
    // A rate quoted with four decimals or more is the rounding of the two amounts.
    await expect(send('600.00', '100.00', '0.1667')).resolves.toBeTruthy();
  });

  it('on a card payment, except to clear exactly what is already owed', async () => {
    const w = await world('D8-PAY');
    await transactions.createExpense(w.h, {
      cardId: w.card,
      categoryId: w.expenseCategoryId,
      amount: '99.00',
      currency: 'EUR',
      date: day('2026-03-10'),
      description: 'x',
    });
    const pay = (amount: string) =>
      transactions.payCardStatement(w.h, { cardId: w.card, fromAccountId: w.bank, amount, date: day('2026-03-11') });
    await refused(w.h, () => pay('0.000001'), /casas decimais/);
    // A historical sub-cent residue: it must stay payable, to the last unit.
    await prisma.cardStatement.updateMany({ where: { cardId: w.card }, data: { totalAmount: '98.999999' } });
    await refused(w.h, () => pay('98.999998'));
    await expect(pay('98.999999')).resolves.toBeTruthy();
  });

  it('on bills, their lines, payments and adjustments', async () => {
    const w = await world('D8-BILL');
    await refused(w.h, () => w.bill('10.001'), /casas decimais/);
    await refused(w.h, () => w.bill('10.00', { lines: [{ description: 'l', amount: '10.001' }] }), /casas decimais/);
    // Quantities and unit prices keep their precision.
    const ok = await w.bill('10.00', {
      consumption: '12.345678',
      lines: [{ description: 'energia', quantity: '12.345678', unitPrice: '0.123456', amount: '10.00' }],
    });
    const debit = await w.expense('10.00');
    await refused(w.h, () => audit.linkPayment(w.h, ok.id, debit.id, undefined, '1.001'), /casas decimais/);
    await refused(w.h, () => adjustments.create(w.h, ok.id, { kind: 'REDUCTION', amount: '0.001' }), /casas decimais/);
  });

  it('on recurrences, calendar entries and opening balances', async () => {
    const w = await world('D8-REC');
    const rule = { name: 'Renda', currency: 'EUR', frequency: 'MONTHLY' as const, dayOfMonth: 5, startDate: day('2026-03-05') };
    await refused(w.h, () => recurring.create(w.h, { ...rule, expectedAmount: '1.234' }), /casas decimais/);
    const created = await recurring.create(w.h, { ...rule, expectedAmount: '100.00' });
    await refused(w.h, () => recurring.update(w.h, created.id, { expectedAmount: '100.001' }), /casas decimais/);
    await refused(
      w.h,
      () => calendar.createManual(w.h, { title: 'IRS', startDate: day('2026-04-01'), amount: '1.001', currency: 'EUR' }),
      /casas decimais/,
    );
    const entry = await calendar.createManual(w.h, { title: 'IUC', startDate: day('2026-04-01'), amount: '1.00', currency: 'EUR' });
    await refused(w.h, () => calendar.updateManual(w.h, entry.id, { amount: '1.001' }), /casas decimais/);
    await refused(w.h, () => w.account('EUR', '1.001'), /casas decimais/);
    await refused(w.h, () => w.account('JPY', '100.5'), /casas decimais/);
    await refused(w.h, () => accounts.update(w.h, w.bank, { openingBalance: '1.001' }), /casas decimais/);
  });

  it('never rewrites a stored sub-cent value, and accepts it back unchanged', async () => {
    const w = await world('D8-HIST');
    const rule = await recurring.create(w.h, {
      name: 'Antiga',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 5,
      startDate: day('2026-03-05'),
      expectedAmount: '100.00',
    });
    await prisma.recurringRule.update({ where: { id: rule.id }, data: { expectedAmount: '100.005' } });
    await recurring.update(w.h, rule.id, { name: 'Antiga renomeada', expectedAmount: '100.005000' });
    expect((await prisma.recurringRule.findUniqueOrThrow({ where: { id: rule.id } })).expectedAmount!.toString()).toBe('100.005');

    const fresh = await w.account();
    await prisma.financialAccount.update({ where: { id: fresh }, data: { openingBalance: '5.000001' } });
    await expect(accounts.update(w.h, fresh, { name: 'Outro nome', openingBalance: '5.000001' })).resolves.toBeTruthy();
  });

  it('on meal card movements', async () => {
    const w = await world('D8-MEAL');
    const card = await benefits.create(w.h, {
      name: 'Refeição',
      currency: 'EUR',
      openingBalance: '50.00',
      openingBalanceDate: day('2026-01-01'),
    });
    const id = (card as { id: string }).id;
    await refused(w.h, () => benefits.topUp(w.h, id, { amount: '1.001', date: day('2026-03-10') }), /casas decimais/);
    await refused(
      w.h,
      () => benefits.purchase(w.h, id, { amount: '1.001', date: day('2026-03-10'), description: 'c', categoryId: w.expenseCategoryId }),
      /casas decimais/,
    );
    const bank = w.bank;
    // The part paid by other means is an amount too, even when the total is whole.
    await refused(
      w.h,
      () =>
        benefits.purchase(w.h, id, {
          amount: '10.00',
          date: day('2026-03-10'),
          description: 'c',
          categoryId: w.expenseCategoryId,
          otherPayment: { accountId: bank, amount: '1.001' },
        }),
      /otherPayment.*casas decimais/,
    );
    const bought = await benefits.purchase(w.h, id, {
      amount: '10.00',
      date: day('2026-03-10'),
      description: 'c',
      categoryId: w.expenseCategoryId,
    });
    await refused(
      w.h,
      () => benefits.reverse(w.h, id, (bought as { id: string }).id, { amount: '0.001', date: day('2026-03-11') }),
      /casas decimais/,
    );
  });

  it('on refund links, except to take exactly what is still eligible', async () => {
    const w = await world('D8-REFUND');
    const spent = await w.expense('10.00');
    const received = await transactions.createIncome(w.h, {
      accountId: w.bank,
      categoryId: w.incomeCategoryId,
      amount: '10.00',
      currency: 'EUR',
      date: day('2026-03-11'),
      description: 'devolução',
    });
    const link = (amount: string) =>
      refunds.link(w.h, { creditTransactionId: received.id, allocations: [{ expenseTransactionId: spent.id, amount }] });
    await refused(w.h, () => link('1.001'), /casas decimais/);
    await expect(link('10.00')).resolves.toBeTruthy();
  });
});

describe('DOM-011 / FIN-007: installments that cannot be made are refused clearly', () => {
  it.each([
    ['more installments than cents', { totalAmount: '0.05', installmentCount: 12 }],
    ['a zero total', { totalAmount: '0', installmentCount: 2 }],
    ['one cent in two', { totalAmount: '0.01', installmentCount: 2 }],
    ['a zero financed amount', { financedAmount: '0' }],
    ['FIN-008: a sub-cent total', { totalAmount: '100.005' }],
    ['FIN-008: a sub-cent financed amount', { financedAmount: '100.005' }],
    ['FIN-008: half a yen', { totalAmount: '100.5', currency: 'JPY' }],
    ['FIN-009: a first statement in 1900', { firstStatementMonth: '1900-01' }],
    ['FIN-009: a first statement in the month before the purchase', { firstStatementMonth: '2026-02' }],
    ['FIN-009: less financed than the purchase', { financedAmount: '1.00' }],
    ['a zero purchase, even with something financed', { totalAmount: '0', financedAmount: '10.00' }],
  ])('%s', async (_label, extra) => {
    const w = await world('PLAN');
    // A yen purchase needs a yen card, or it is refused for the wrong reason.
    const yen = 'currency' in extra ? (await cards.create(w.h, { name: 'Iene', currency: 'JPY', closingDay: 20, dueDay: 28 })).id : w.card;
    await refused(w.h, () => w.plan({ cardId: yen, ...extra }));
  });

  it('accepts the purchase month and later, and the installments add up to the total exactly', async () => {
    const w = await world('PLAN-SUM');
    // Oracle in whole cents, independent of the code under test.
    const cents = (v: string) => BigInt(v.replace('.', '').padEnd(v.replace('.', '').length + 2 - (v.split('.')[1]?.length ?? 0), '0'));
    for (const [total, count, first] of [
      ['100.00', 3, '2026-03'],
      ['1000.01', 7, '2026-05'],
      ['0.12', 12, undefined],
      ['99999.99', 24, undefined],
    ] as const) {
      const { planId } = await w.plan({ totalAmount: total, installmentCount: count, firstStatementMonth: first });
      const rows = await prisma.installment.findMany({ where: { planId } });
      expect(rows).toHaveLength(count);
      expect(rows.reduce((sum, r) => sum + cents(r.amount.toFixed(2)), 0n)).toBe(cents(total));
      expect(rows.every((r) => r.amount.decimalPlaces() <= 2 && r.amount.greaterThan(0))).toBe(true);
    }
    await expect(w.plan({ totalAmount: '100.00', financedAmount: '110.00' })).resolves.toBeTruthy();
  });
});

describe('FIN-009: contradictory input is refused', () => {
  it('a same-currency transfer that says another amount arrived', async () => {
    const w = await world('CONTRA');
    const other = await w.account();
    const t = { fromAccountId: w.bank, toAccountId: other, amount: '10', currency: 'EUR', date: day('2026-03-10'), description: 't' };
    await refused(w.h, () => transactions.createTransfer(w.h, { ...t, receivedAmount: '999' }));
    await refused(w.h, () => transactions.createTransfer(w.h, { ...t, receivedAmount: '999', receivedCurrency: 'eur' }));
    await expect(transactions.createTransfer(w.h, { ...t, receivedAmount: '10.00', receivedCurrency: 'EUR' })).resolves.toBeTruthy();
  });

  it('a credit card account without a card', async () => {
    const w = await world('ORPHAN');
    for (const kind of ['ASSET', 'LIABILITY'] as const) {
      await refused(w.h, () => accounts.create(w.h, { name: `orfa ${kind}`, kind, type: 'CREDIT_CARD', currency: 'EUR' }), /cart/i);
    }
  });
});

describe('FIN-007: a zero exchange rate', () => {
  it('is a bad request', async () => {
    const w = await world('RATE0');
    const real = await w.account('BRL');
    await refused(w.h, () =>
      transactions.createTransfer(w.h, {
        fromAccountId: w.bank,
        toAccountId: real,
        amount: '10',
        currency: 'EUR',
        receivedAmount: '60',
        receivedCurrency: 'BRL',
        exchangeRate: '0',
        date: day('2026-03-10'),
        description: 't',
      }),
    );
  });
});

// The bodies allow null on optional fields, and the services treat it as absent.
describe('an optional field sent as null is the same as leaving it out', () => {
  const none = null as unknown as undefined;

  it('on an opening balance, a financed amount and an exchange rate', async () => {
    const w = await world('NULLS');
    await expect(
      accounts.create(w.h, { name: 'Sem saldo', kind: 'ASSET', type: 'CASH', currency: 'EUR', openingBalance: none }),
    ).resolves.toBeTruthy();
    await expect(w.plan({ financedAmount: none, firstStatementMonth: none })).resolves.toBeTruthy();
    const other = await w.account();
    await expect(
      transactions.createTransfer(w.h, {
        fromAccountId: w.bank,
        toAccountId: other,
        amount: '1.00',
        currency: 'EUR',
        receivedAmount: none,
        exchangeRate: none,
        feeAmount: none,
        date: day('2026-03-10'),
        description: 't',
      }),
    ).resolves.toBeTruthy();
  });
});

// A key recorded before D8 can hold a sub-cent amount: sending it again after
// the update must still find the first result, not refuse it.
describe('a repeated request is recognised before the amount is judged', () => {
  it('on meal card top-ups and purchases, and on calendar entries', async () => {
    const w = await world('REPLAY');
    const id = (await benefits.create(w.h, { name: 'Refeição', currency: 'EUR', openingBalance: '50.00' })).id;
    const topUp = { amount: '5.00', date: day('2026-03-11'), idempotencyKey: 'replay-topup-0001' };
    const buy = {
      amount: '1.00',
      date: day('2026-03-11'),
      description: 'c',
      categoryId: w.expenseCategoryId,
      idempotencyKey: 'replay-buy-00001',
    };
    const event = { title: 'IRS', startDate: day('2026-04-01'), amount: '7.00', currency: 'EUR', idempotencyKey: 'replay-event-0001' };
    const first = {
      topUp: await benefits.topUp(w.h, id, topUp),
      buy: await benefits.purchase(w.h, id, buy),
      event: await calendar.createManual(w.h, event),
    };

    // What the version before D8 would have stored for these keys.
    // A booked line never changes (ADR-0057), so the old rows are forged with the triggers off.
    await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
      // Nor did it keep a digest of the request (FIN-009).
      prisma.$executeRaw`UPDATE core.audit_events SET "idempotencyKey" = split_part("idempotencyKey", '#', 1) WHERE "entityId" IN (${first.topUp.id}::uuid, ${first.buy.id}::uuid)`,
      prisma.$executeRaw`UPDATE finance.postings SET amount = amount + 0.005 * sign(amount) WHERE "transactionId" IN (${first.topUp.id}::uuid, ${first.buy.id}::uuid)`,
    ]);
    await prisma.calendarEvent.update({ where: { id: first.event.id }, data: { amount: '7.005' } });

    await expect(benefits.topUp(w.h, id, { ...topUp, amount: '5.005' })).resolves.toMatchObject({ id: first.topUp.id, replayed: true });
    await expect(benefits.purchase(w.h, id, { ...buy, amount: '1.005' })).resolves.toMatchObject({ id: first.buy.id, replayed: true });
    await expect(calendar.createManual(w.h, { ...event, amount: '7.005' })).resolves.toMatchObject({ id: first.event.id, replayed: true });
    // A new request with those decimals is still refused.
    await refused(w.h, () => benefits.topUp(w.h, id, { ...topUp, amount: '5.005', idempotencyKey: 'replay-topup-0002' }), /casas decimais/);
    await refused(
      w.h,
      () => calendar.createManual(w.h, { ...event, amount: '7.005', idempotencyKey: 'replay-event-0002' }),
      /casas decimais/,
    );
  });
});
