/**
 * Movements posted straight to a credit card account (not through `cardId`)
 * against a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { NotFoundException } from '@nestjs/common';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { FilesystemStorage } from '../../src/platform/storage/filesystem-storage';
import { newId } from '../../src/shared/id';
import { replayMigrationSql } from './migration-replay';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { Prisma } from '@prisma/client';

const { prisma, ledger, accounts, cards, transactions } = connect();
const imports = new ImportsService(prisma, ledger, new FilesystemStorage(mkdtempSync(join(tmpdir(), 'cards-it-'))), cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const two = (value: string) => new Prisma.Decimal(value).toFixed(2);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Card closing on the 20th and due on the 28th, plus a bank account. */
async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '5000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const card = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
  const buy = (amount: string, date = '2026-11-04') =>
    transactions.createExpense(h, {
      cardId: card,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day(date),
      description: `Compra ${amount}`,
    });
  const credit = (amount: string, date = '2026-11-10') =>
    transactions.createIncome(h, {
      accountId: cardAccount,
      categoryId: H.incomeCategoryId,
      amount,
      currency: 'EUR',
      date: day(date),
      description: `Devolução ${amount}`,
    });
  const pay = (amount: string, statementId: string, date = '2026-11-25') =>
    transactions.payCardStatement(h, { cardId: card, fromAccountId: bank, amount, date: day(date), statementId });
  const statement = async (id: string) => {
    const s = await prisma.cardStatement.findUniqueOrThrow({ where: { id } });
    return { total: s.totalAmount.toFixed(2), paid: s.paidAmount.toFixed(2), status: s.status };
  };
  /** [closing, total, paid, credit applied, outstanding, credit carried on, status], oldest first. */
  const chain = async () =>
    // Read on a fixed day, before any due date: the status follows the calendar.
    (await cards.listStatements(h, card, { role: 'OWNER', personId: null }, day('2026-11-20')))
      .reverse()
      .map((s) => [
        s.closingDate,
        two(s.totalAmount),
        two(s.paidAmount),
        two(s.creditApplied),
        two(s.outstanding),
        two(s.creditCarriedForward),
        s.status,
      ]);
  const debt = async () =>
    (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === cardAccount)!.balance;
  return { ...H, h, bank, card, cardAccount, buy, credit, pay, statement, chain, debt };
}

describe('a refund to the card', () => {
  it('lowers the statement of its cycle, and what can be paid', async () => {
    const w = await world('CARD-REFUND');
    const { cardStatementId } = await w.buy('200');
    expect((await w.credit('50')).cardStatementId).toBe(cardStatementId);
    expect(await w.statement(cardStatementId!)).toEqual({ total: '150.00', paid: '0.00', status: 'OPEN' });
    await expect(await refusalOf(w.pay('150.01', cardStatementId!))).toMatch(/excede/);
    await w.pay('150', cardStatementId!);
    expect(await w.statement(cardStatementId!)).toEqual({ total: '150.00', paid: '150.00', status: 'PAID' });
    expect(await w.debt()).toBe('0.000000');
  });

  it('cancelling the refund restores the statement', async () => {
    const w = await world('CARD-REFUND-CANCEL');
    const { cardStatementId } = await w.buy('80');
    const refund = await w.credit('30');
    await transactions.cancel(w.h, refund.id, 'engano');
    expect(await w.statement(cardStatementId!)).toMatchObject({ total: '80.00' });
  });

  it('the cycle follows the closing day, like a purchase', async () => {
    const w = await world('CARD-REFUND-CYCLE');
    const november = await w.buy('100', '2026-11-20');
    const december = await w.buy('100', '2026-11-21');
    await w.credit('10', '2026-11-20');
    await w.credit('25', '2026-11-21');
    expect((await w.statement(november.cardStatementId!)).total).toBe('90.00');
    expect((await w.statement(december.cardStatementId!)).total).toBe('75.00');
  });

  it('in a cycle with no statement: creates it and holds the amount as credit', async () => {
    const w = await world('CARD-REFUND-EMPTY');
    const refund = await w.credit('15');
    expect(await w.chain()).toEqual([['2026-11-20', '-15.00', '0.00', '0.00', '0.00', '15.00', 'OPEN']]);
    expect(refund.cardStatementId).toBeDefined();
    await w.buy('40', '2026-12-04');
    expect(await w.chain()).toEqual([
      ['2026-11-20', '-15.00', '0.00', '0.00', '0.00', '15.00', 'OPEN'],
      ['2026-12-20', '40.00', '0.00', '15.00', '25.00', '0.00', 'PARTIALLY_PAID'],
    ]);
    expect(await w.debt()).toBe('-25.000000');
  });

  it('money received in a bank account is not touched by any of this', async () => {
    const w = await world('CARD-REFUND-BANK');
    const result = await transactions.createIncome(w.h, {
      accountId: w.bank,
      categoryId: w.incomeCategoryId,
      amount: '10',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'Receita',
    });
    expect(result.cardStatementId).toBeUndefined();
  });

  it('against a simultaneous full payment: either it is refused or the refund becomes credit', async () => {
    for (let round = 0; round < 6; round++) {
      const w = await world('CARD-REFUND-RACE');
      const { cardStatementId } = await w.buy('100');
      const [refund, payment] = await Promise.allSettled([w.credit('60'), w.pay('100', cardStatementId!)]);
      expect(refund.status).toBe('fulfilled');
      expect((await w.chain())[0]!.slice(1, 6)).toEqual(
        payment.status === 'fulfilled' ? ['40.00', '100.00', '0.00', '0.00', '60.00'] : ['40.00', '0.00', '0.00', '40.00', '0.00'],
      );
      expect(await w.debt()).toBe(payment.status === 'fulfilled' ? '60.000000' : '-40.000000');
    }
  });

  it('two simultaneous refunds both count, and the excess is credit', async () => {
    for (let round = 0; round < 6; round++) {
      const w = await world('CARD-REFUND-TWO');
      await w.buy('100');
      await Promise.all([w.credit('70'), w.credit('70')]);
      expect(await w.chain()).toEqual([['2026-11-20', '-40.00', '0.00', '0.00', '0.00', '40.00', 'OPEN']]);
      expect(await w.debt()).toBe('40.000000');
    }
  });

  it('simultaneous purchases and refunds across new cycles never deadlock and stay consistent', async () => {
    const w = await world('CARD-STRESS');
    await Promise.all([
      w.credit('50', '2026-09-10'),
      w.buy('20', '2026-10-10'),
      w.buy('20', '2026-11-10'),
      w.credit('5', '2026-12-10'),
      w.buy('40', '2026-12-11'),
      w.buy('10', '2027-01-10'),
      w.credit('1', '2027-02-10'),
    ]);
    const stored = await w.chain();
    await cards.recalculateCard(w.card);
    expect(await w.chain()).toEqual(stored);
    expect(stored.map((r) => [r[0], r[3], r[5]])).toEqual([
      ['2026-09-20', '0.00', '50.00'],
      ['2026-10-20', '20.00', '30.00'],
      ['2026-11-20', '20.00', '10.00'],
      ['2026-12-20', '10.00', '0.00'],
      ['2027-01-20', '0.00', '0.00'],
      ['2027-02-20', '0.00', '1.00'],
    ]);
  });

  it('another household can neither post to the card nor change its statement', async () => {
    const a = await world('CARD-ISO-A');
    const b = await world('CARD-ISO-B');
    const { cardStatementId } = await a.buy('100');
    await expect(
      transactions.createIncome(b.h, {
        accountId: a.cardAccount,
        categoryId: b.incomeCategoryId,
        amount: '10',
        currency: 'EUR',
        date: day('2026-11-10'),
        description: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect((await a.statement(cardStatementId!)).total).toBe('100.00');
  });
});

describe('a purchase posted to the card account', () => {
  it('enters the statement of its date, like one made through the card', async () => {
    const w = await world('CARD-ACC-BUY');
    const first = await w.buy('100');
    const direct = await transactions.createExpense(w.h, {
      accountId: w.cardAccount,
      categoryId: w.expenseCategoryId,
      amount: '35',
      currency: 'EUR',
      date: day('2026-11-05'),
      description: 'Direta',
    });
    expect(direct.cardStatementId).toBe(first.cardStatementId);
    expect((await w.statement(first.cardStatementId!)).total).toBe('135.00');
  });

  it('imported card lines: charges enter their statement; positive lines without a choice are ignored', async () => {
    const w = await world('CARD-IMPORT');
    const batch = await imports.createBatch(w.h, {
      accountId: w.cardAccount,
      filename: 'cartao.csv',
      content: 'Data;Descricao;Montante\n04-11-2026;LOJA FICTICIA;-60,00\n10-11-2026;CREDITO FICTICIO;20,00',
      mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
    });
    const result = await imports.confirm(w.h, batch.batchId, [
      { recordId: batch.records[0]!.id, categoryId: w.expenseCategoryId },
      { recordId: batch.records[1]!.id, categoryId: w.incomeCategoryId },
    ]);
    expect(result).toMatchObject({ imported: 1, skipped: 1 });
    expect(result.errors.map((e) => e.message)).toEqual([expect.stringMatching(/reembolso ou o pagamento/)]);
    const rows = await prisma.transaction.findMany({ where: { householdId: w.h }, orderBy: { date: 'asc' } });
    expect(rows.map((r) => [r.kind, r.cardStatementId !== null])).toEqual([['EXPENSE', true]]);
    expect((await w.statement(rows[0]!.cardStatementId!)).total).toBe('60.00');
  });
});

type Step = (w: Awaited<ReturnType<typeof world>>) => Promise<unknown>;

function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

describe('the order of recording never changes the result (decision C2-A)', () => {
  const buyNov: Step = (w) => w.buy('100', '2026-11-04');
  const buyDec: Step = (w) => w.buy('60', '2026-12-04');
  const refund =
    (amount: string, date = '2026-11-10'): Step =>
    (w) =>
      w.credit(amount, date);
  const cases: Array<[string, Step[], Array<Array<string>>, string]> = [
    [
      'total refund',
      [buyNov, buyDec, refund('100')],
      [
        ['2026-11-20', '0.00', '0.00', '0.00', '0.00', '0.00'],
        ['2026-12-20', '60.00', '0.00', '0.00', '60.00', '0.00'],
      ],
      '-60.000000',
    ],
    [
      'partial refund',
      [buyNov, buyDec, refund('30')],
      [
        ['2026-11-20', '70.00', '0.00', '0.00', '70.00', '0.00'],
        ['2026-12-20', '60.00', '0.00', '0.00', '60.00', '0.00'],
      ],
      '-130.000000',
    ],
    [
      'several refunds',
      [buyNov, buyDec, refund('30'), refund('45')],
      [
        ['2026-11-20', '25.00', '0.00', '0.00', '25.00', '0.00'],
        ['2026-12-20', '60.00', '0.00', '0.00', '60.00', '0.00'],
      ],
      '-85.000000',
    ],
    [
      'refund above the debt of the cycle',
      [buyNov, buyDec, refund('130')],
      [
        ['2026-11-20', '-30.00', '0.00', '0.00', '0.00', '30.00'],
        ['2026-12-20', '60.00', '0.00', '30.00', '30.00', '0.00'],
      ],
      '-30.000000',
    ],
    [
      'refund above the whole card debt',
      [buyNov, buyDec, refund('200')],
      [
        ['2026-11-20', '-100.00', '0.00', '0.00', '0.00', '100.00'],
        ['2026-12-20', '60.00', '0.00', '60.00', '0.00', '40.00'],
      ],
      '40.000000',
    ],
  ];

  for (const [label, steps, expected, debt] of cases) {
    it(`${label}: same statements in every order`, async () => {
      for (const order of permutations(steps)) {
        const w = await world('CARD-ORDER');
        for (const step of order) await step(w);
        expect((await w.chain()).map((row) => row.slice(0, 6))).toEqual(expected);
        expect(await w.debt()).toBe(debt);
      }
    }, 60_000);
  }

  it('a refund after the statement was paid becomes credit for the next one, whenever the next purchase is recorded', async () => {
    for (const purchaseFirst of [true, false]) {
      const w = await world('CARD-AFTER-PAID');
      const { cardStatementId } = await w.buy('100');
      await w.pay('100', cardStatementId!);
      if (purchaseFirst) await w.buy('60', '2026-12-04');
      await w.credit('25');
      if (!purchaseFirst) await w.buy('60', '2026-12-04');
      expect(await w.chain()).toEqual([
        ['2026-11-20', '75.00', '100.00', '0.00', '0.00', '25.00', 'PAID'],
        ['2026-12-20', '60.00', '0.00', '25.00', '35.00', '0.00', 'PARTIALLY_PAID'],
      ]);
      expect(await w.debt()).toBe('-35.000000');
      const next = (await cards.listStatements(w.h, w.card, { role: 'OWNER', personId: null }))[0]!;
      await expect(await refusalOf(w.pay('35.01', next.id))).toMatch(/excede/);
      await w.pay('35', next.id);
      expect((await w.chain())[1]).toEqual(['2026-12-20', '60.00', '35.00', '25.00', '0.00', '0.00', 'PAID']);
      expect(await w.debt()).toBe('0.000000');
    }
  });

  it('cancelling a refund takes the credit back from the following statements', async () => {
    const w = await world('CARD-CREDIT-UNDO');
    await w.buy('20');
    const refund = await w.credit('90');
    await w.buy('50', '2026-12-04');
    expect((await w.chain())[1]).toEqual(['2026-12-20', '50.00', '0.00', '50.00', '0.00', '20.00', 'PAID']);
    await transactions.cancel(w.h, refund.id, 'engano');
    expect((await w.chain()).map((row) => row.slice(0, 6))).toEqual([
      ['2026-11-20', '20.00', '0.00', '0.00', '20.00', '0.00'],
      ['2026-12-20', '50.00', '0.00', '0.00', '50.00', '0.00'],
    ]);
  });

  it('the migration backfill matches what the API calculates', async () => {
    const w = await world('CARD-BACKFILL');
    const nov = await w.buy('100');
    await w.pay('100', nov.cardStatementId!);
    await w.credit('130');
    await w.buy('45', '2026-12-04');
    await w.buy('200', '2027-01-04');
    const expected = await w.chain();
    // As the data was before the migration: no carry, statuses from payments only.
    await prisma.$executeRaw`
      UPDATE finance.card_statements SET "creditBroughtForward" = 0, "creditApplied" = 0,
        status = CASE WHEN "paidAmount" > 0 THEN 'PAID' ELSE 'OPEN' END::"finance"."StatementStatus"
      WHERE "cardId" = ${w.card}::uuid`;
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261126250000_card_credit_carry/migration.sql'), 'utf8');
    await replayMigrationSql(prisma, sql.slice(sql.indexOf('DO $$')));
    expect(await w.chain()).toEqual(expected);
  });

  it('a payment without a statement goes to the oldest one still owing after credit', async () => {
    const w = await world('CARD-PAY-OLDEST');
    await w.credit('50', '2026-10-10');
    await w.buy('50', '2026-11-04');
    const dec = await w.buy('80', '2026-12-04');
    await transactions.payCardStatement(w.h, { cardId: w.card, fromAccountId: w.bank, amount: '80', date: day('2026-12-30') });
    expect(await w.statement(dec.cardStatementId!)).toEqual({ total: '80.00', paid: '80.00', status: 'PAID' });
    await expect(
      await refusalOf(transactions.payCardStatement(w.h, { cardId: w.card, fromAccountId: w.bank, amount: '1', date: day('2026-12-30') })),
    ).toMatch(/não tem valor em dívida/);
  });

  it('a card payment is neither income nor an expense', async () => {
    const w = await world('CARD-PAY-REPORT');
    const { cardStatementId } = await w.buy('100');
    await w.credit('30');
    const totals = async () =>
      (
        await prisma.posting.findMany({
          where: { categoryId: { not: null }, transaction: { householdId: w.h, status: { not: 'CANCELLED' } } },
        })
      )
        .map((p) => p.amount.toFixed(2))
        .sort();
    const before = await totals();
    await w.pay('70', cardStatementId!);
    expect(await totals()).toEqual(before);
  });
});

describe('recording a refund from the card (decision C5-A)', () => {
  const input = (w: Awaited<ReturnType<typeof world>>, amount: string, extra: Record<string, unknown> = {}) => ({
    cardId: w.card,
    categoryId: w.incomeCategoryId,
    amount,
    date: day('2026-11-12'),
    description: 'Devolução na loja',
    idempotencyKey: newId(),
    ...extra,
  });

  it('without a purchase it is unidentified income on the statement of its date', async () => {
    const w = await world('C5-PLAIN');
    const result = await transactions.recordCardRefund(w.h, input(w, '25'));
    expect(result).toMatchObject({ linked: '0.000000', unidentified: '25.000000', replayed: false });
    expect((await w.chain())[0]!.slice(1, 6)).toEqual(['-25.00', '0.00', '0.00', '0.00', '25.00']);
  });

  it('with a purchase, links up to what it can still receive and leaves the rest unidentified', async () => {
    const w = await world('C5-LINK');
    const purchase = await w.buy('40');
    const first = await transactions.recordCardRefund(w.h, input(w, '15', { purchaseTransactionId: purchase.id }));
    expect(first).toMatchObject({ linked: '15.000000', unidentified: '0.000000' });
    const second = await transactions.recordCardRefund(w.h, input(w, '30', { purchaseTransactionId: purchase.id }));
    expect(second).toMatchObject({ linked: '25.000000', unidentified: '5.000000' });
    await expect(await refusalOf(transactions.recordCardRefund(w.h, input(w, '1', { purchaseTransactionId: purchase.id })))).toMatch(
      /totalmente devolvida/,
    );
    expect(await w.debt()).toBe('5.000000');
  });

  it('a repeated or simultaneous request records it once; the same key with other data is refused', async () => {
    const w = await world('C5-IDEMPOTENT');
    const purchase = await w.buy('100');
    const request = input(w, '10', { purchaseTransactionId: purchase.id });
    const results = await Promise.all([1, 2, 3].map(() => transactions.recordCardRefund(w.h, request)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'INCOME' } })).toBe(1);
    await expect(await refusalOf(transactions.recordCardRefund(w.h, { ...request, amount: '11' }))).toMatch(/dados diferentes/);
    await expect(await refusalOf(transactions.recordCardRefund(w.h, { ...request, purchaseTransactionId: undefined }))).toMatch(
      /dados diferentes/,
    );
  });

  it('is all or nothing, and only accepts purchases of this card and household', async () => {
    const w = await world('C5-ISO');
    const other = await world('C5-ISO-B');
    const foreign = await other.buy('50');
    const bankExpense = await transactions.createExpense(w.h, {
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      amount: '50',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'Banco',
    });
    for (const purchaseTransactionId of [foreign.id, bankExpense.id]) {
      await expect(transactions.recordCardRefund(w.h, input(w, '10', { purchaseTransactionId }))).rejects.toBeInstanceOf(NotFoundException);
    }
    await expect(transactions.recordCardRefund(w.h, { ...input(w, '10'), cardId: other.card })).rejects.toBeInstanceOf(NotFoundException);
    // A link that cannot exist (the purchase was cancelled) leaves no income behind.
    const gone = await w.buy('20');
    await transactions.cancel(w.h, gone.id, 'engano');
    await expect(transactions.recordCardRefund(w.h, input(w, '10', { purchaseTransactionId: gone.id }))).rejects.toThrow();
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'INCOME' } })).toBe(0);
  });
});

describe('older movements without a statement (decision C3-B)', () => {
  /** A movement recorded before statements covered it. */
  async function legacy(label: string) {
    const w = await world(label);
    const nov = await w.buy('100');
    const refund = await w.credit('130', '2026-11-10');
    const orphanBuy = await w.buy('20', '2026-10-05');
    await w.buy('60', '2026-12-04');
    for (const id of [refund.id, orphanBuy.id]) await prisma.transaction.update({ where: { id }, data: { cardStatementId: null } });
    await cards.recalculateCard(w.card);
    return { ...w, nov, refund, orphanBuy };
  }

  it('lists them with the figures before and after, changing nothing', async () => {
    const w = await legacy('C3-LIST');
    const before = await w.chain();
    const list = (await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null })).items;
    expect(list.map((m) => [m.id, m.kind, two(m.amount), m.preview.statementClosingDate])).toEqual([
      [w.orphanBuy.id, 'EXPENSE', '20.00', '2026-10-20'],
      [w.refund.id, 'INCOME', '130.00', '2026-11-20'],
    ]);
    expect(
      list[1]!.preview.changes.map((c) => [
        c.closingDate,
        two(c.before.outstanding),
        two(c.after.outstanding),
        two(c.after.creditCarriedForward),
      ]),
    ).toEqual([
      ['2026-11-20', '100.00', '0.00', '30.00'],
      ['2026-12-20', '60.00', '30.00', '0.00'],
    ]);
    expect(await w.chain()).toEqual(before);
  });

  it('assigns one at a time, exactly as previewed, with revision and audit', async () => {
    const w = await legacy('C3-ASSIGN');
    const preview = (await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null })).items[1]!.preview;
    const result = await cards.assignMovement(w.h, w.card, w.refund.id, { role: 'OWNER', personId: null });
    expect(result.changes).toEqual(preview.changes);
    const chain = await w.chain();
    for (const change of preview.changes) {
      const row = chain.find((r) => r[0] === change.closingDate)!;
      expect([row[1], row[4], row[5]]).toEqual([
        two(change.after.total),
        two(change.after.outstanding),
        two(change.after.creditCarriedForward),
      ]);
    }
    expect((await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null })).items.map((m) => m.id)).toEqual([
      w.orphanBuy.id,
    ]);
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { householdId: w.h, action: 'transaction.statement_assigned' } });
    expect(audit.reason).toContain('fatura 2026-11-20');
    expect(await prisma.transactionRevision.count({ where: { transactionId: w.refund.id } })).toBe(1);
  });

  it('two simultaneous confirmations assign once; other households and cards are not found', async () => {
    const w = await legacy('C3-RACE');
    const results = await Promise.allSettled(
      [1, 2].map(() => cards.assignMovement(w.h, w.card, w.refund.id, { role: 'OWNER', personId: null })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const other = await world('C3-ISO');
    await expect(cards.assignMovement(other.h, w.card, w.orphanBuy.id, { role: 'OWNER', personId: null })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(cards.unassignedMovements(other.h, w.card, { role: 'OWNER', personId: null })).rejects.toBeInstanceOf(NotFoundException);
    await expect(cards.assignMovement(other.h, other.card, w.orphanBuy.id, { role: 'OWNER', personId: null })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('positive lines of a card statement (decision C4-A)', () => {
  const csv = (...lines: string[]) => ['Data;Descricao;Montante', ...lines].join('\n');
  const mapping = {
    date: 'Data',
    description: 'Descricao',
    amount: 'Montante',
    dateFormat: 'DMY' as const,
    decimalSeparator: ',' as const,
  };
  const upload = (w: Awaited<ReturnType<typeof world>>, ...lines: string[]) =>
    imports.createBatch(w.h, { accountId: w.cardAccount, filename: 'cartao.csv', content: csv(...lines), mapping });

  it('suggests without deciding, and only on positive card lines', async () => {
    const w = await world('C4-SUGGEST');
    const { cardStatementId } = await w.buy('300');
    const paid = await w.pay('80', cardStatementId!, '2026-11-24');
    const batch = await upload(
      w,
      '26-11-2026;TRANSF FICTICIA;80,00',
      '10-11-2026;DEVOLUCAO LOJA;20,00',
      '11-11-2026;CREDITO FICTICIO;7,00',
      '12-11-2026;LOJA FICTICIA;-9,00',
    );
    const byLine = [...batch.records].sort((a, b) => a.lineNumber - b.lineNumber).map((r) => r.cardCredit);
    expect(byLine.map((c) => c?.suggestion?.kind ?? null)).toEqual(['PAYMENT', 'REFUND', null, null]);
    expect(byLine[0]!.existingPayment?.transactionId).toBe(paid.id);
    expect(byLine[3]).toBeNull();
  });

  it('a refund line is income on the statement of its date and requires an income category', async () => {
    const w = await world('C4-REFUND');
    await w.buy('100');
    const batch = await upload(w, '10-11-2026;DEVOLUCAO LOJA;130,00');
    const recordId = batch.records[0]!.id;
    const wrong = await imports.confirm(w.h, batch.batchId, [{ recordId, cardLine: 'REFUND', categoryId: w.expenseCategoryId }]);
    expect(wrong.errors[0]!.message).toMatch(/categoria de receita/);
    expect(await imports.confirm(w.h, batch.batchId, [{ recordId, cardLine: 'REFUND', categoryId: w.incomeCategoryId }])).toMatchObject({
      imported: 1,
    });
    expect((await w.chain())[0]!.slice(1, 6)).toEqual(['-30.00', '0.00', '0.00', '0.00', '30.00']);
  });

  it('a new payment needs the account and statement, respects the debt and is not income or expense', async () => {
    const w = await world('C4-PAY');
    const { cardStatementId } = await w.buy('100');
    const batch = await upload(w, '26-11-2026;PAGAMENTO;100,00', '27-11-2026;PAGAMENTO;1,00');
    const [first, second] = [...batch.records].sort((a, b) => a.lineNumber - b.lineNumber);
    const incomplete = await imports.confirm(w.h, batch.batchId, [{ recordId: first!.id, cardLine: 'PAYMENT' }]);
    expect(incomplete.errors[0]!.message).toMatch(/Escolha a conta/);
    const choose = (recordId: string) => ({
      recordId,
      cardLine: 'PAYMENT' as const,
      paymentFromAccountId: w.bank,
      statementId: cardStatementId!,
    });
    const both = await imports.confirm(w.h, batch.batchId, [choose(first!.id), choose(second!.id)]);
    expect(both).toMatchObject({ imported: 1, skipped: 1 });
    expect(both.errors[0]!.message).toMatch(/excede/);
    expect(await prisma.importedRecord.findUniqueOrThrow({ where: { id: second!.id } })).toMatchObject({ isImported: false });
    const payment = await prisma.transaction.findFirstOrThrow({
      where: { householdId: w.h, kind: 'CARD_PAYMENT' },
      include: { postings: true },
    });
    expect(payment.postings.filter((p) => p.categoryId !== null)).toEqual([]);
    expect(payment.importedRecordId).toBe(first!.id);
    expect(await w.statement(cardStatementId!)).toEqual({ total: '100.00', paid: '100.00', status: 'PAID' });
  });

  it('a payment already recorded is linked, never created twice', async () => {
    const w = await world('C4-LINK');
    const { cardStatementId } = await w.buy('200');
    const paid = await w.pay('80', cardStatementId!, '2026-11-24');
    const batch = await upload(w, '26-11-2026;PAGAMENTO;80,00');
    const recordId = batch.records[0]!.id;
    const create = await imports.confirm(w.h, batch.batchId, [
      { recordId, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: cardStatementId! },
    ]);
    expect(create.errors[0]!.message).toMatch(/já está registado/);
    expect(await imports.confirm(w.h, batch.batchId, [{ recordId, cardLine: 'PAYMENT', linkToTransactionId: paid.id }])).toMatchObject({
      imported: 1,
    });
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'CARD_PAYMENT' } })).toBe(1);
  });

  it('simultaneous confirmations create one payment; foreign accounts and statements are refused', async () => {
    const w = await world('C4-RACE');
    const other = await world('C4-RACE-B');
    const { cardStatementId } = await w.buy('100');
    const foreign = await other.buy('100');
    const batch = await upload(w, '26-11-2026;PAGAMENTO;40,00');
    const recordId = batch.records[0]!.id;
    for (const bad of [
      { paymentFromAccountId: other.bank, statementId: cardStatementId! },
      { paymentFromAccountId: w.bank, statementId: foreign.cardStatementId! },
      { paymentFromAccountId: w.cardAccount, statementId: cardStatementId! },
    ]) {
      expect((await imports.confirm(w.h, batch.batchId, [{ recordId, cardLine: 'PAYMENT', ...bad }])).errors).toHaveLength(1);
    }
    const choice = { recordId, cardLine: 'PAYMENT' as const, paymentFromAccountId: w.bank, statementId: cardStatementId! };
    await Promise.allSettled([1, 2, 3].map(() => imports.confirm(w.h, batch.batchId, [choice])));
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'CARD_PAYMENT' } })).toBe(1);
  });
});

describe('reconciling a bank debit with money arriving on a card (decision C6-A)', () => {
  const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);
  async function pairWorld(label: string, amount = '60') {
    const w = await world(label);
    const nov = await w.buy('100');
    const debit = await transactions.createExpense(w.h, {
      accountId: w.bank,
      categoryId: w.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-25'),
      description: 'Débito do cartão',
    });
    const credit = await w.credit(amount, '2026-11-25');
    return { ...w, nov, debit, creditTx: credit };
  }
  const window = [day('2026-11-01'), day('2026-11-30')] as const;

  it('offers the statements that still owe once the credit is replaced, oldest suggested', async () => {
    const w = await pairWorld('C6-LIST');
    const { candidates } = await pairing.candidates(w.h, { role: 'OWNER', personId: null }, ...window);
    const found = candidates.find((c) => c.credit.transactionId === w.creditTx.id)!;
    expect(found.cardPayment!.suggestedStatementId).toBe(w.nov.cardStatementId);
    expect(found.cardPayment!.statements.map((s) => two(s.outstanding))).toEqual(['100.00']);
  });

  it('creates a statement payment, cancelling both originals', async () => {
    const w = await pairWorld('C6-PAIR');
    await expect(await refusalOf(pairing.pair(w.h, w.debit.id, w.creditTx.id))).toMatch(/Escolha a fatura/);
    const { transferId } = await pairing.pair(w.h, w.debit.id, w.creditTx.id, undefined, w.nov.cardStatementId);
    const payment = await prisma.transaction.findUniqueOrThrow({ where: { id: transferId }, include: { postings: true } });
    expect([payment.kind, payment.cardStatementId, payment.postings.filter((p) => p.categoryId).length]).toEqual([
      'CARD_PAYMENT',
      w.nov.cardStatementId,
      0,
    ]);
    expect(await w.statement(w.nov.cardStatementId!)).toEqual({ total: '100.00', paid: '60.00', status: 'PARTIALLY_PAID' });
    expect((await prisma.transaction.findMany({ where: { id: { in: [w.debit.id, w.creditTx.id] } } })).map((t) => t.status)).toEqual([
      'CANCELLED',
      'CANCELLED',
    ]);
    expect(await w.debt()).toBe('-40.000000');
  });

  it('refuses above the debt and changes nothing', async () => {
    const w = await pairWorld('C6-ABOVE', '120');
    const before = await w.chain();
    await expect(await refusalOf(pairing.pair(w.h, w.debit.id, w.creditTx.id, undefined, w.nov.cardStatementId))).toMatch(/excede/);
    expect(await w.chain()).toEqual(before);
    expect(await prisma.transaction.count({ where: { householdId: w.h, status: 'CANCELLED' } })).toBe(0);
  });

  it('never accepts money leaving a card as half of a pair, nor a foreign statement', async () => {
    const w = await pairWorld('C6-ISO');
    const other = await world('C6-ISO-B');
    const foreign = await other.buy('100');
    await expect(pairing.pair(w.h, w.debit.id, w.creditTx.id, undefined, foreign.cardStatementId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const incoming = await transactions.createIncome(w.h, {
      accountId: w.bank,
      categoryId: w.incomeCategoryId,
      amount: '100',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'Entrada',
    });
    await expect(await refusalOf(pairing.pair(w.h, w.nov.id, incoming.id))).toMatch(/sai de um cartão/);
    const { candidates } = await pairing.candidates(w.h, { role: 'OWNER', personId: null }, ...window);
    expect(candidates.some((c) => c.debit.transactionId === w.nov.id)).toBe(false);
  });
});

describe('an ignored positive line (decision C4-A)', () => {
  it('can be imported by loading the file again', async () => {
    const w = await world('C4-LATER');
    await w.buy('50');
    const load = () =>
      imports.createBatch(w.h, {
        accountId: w.cardAccount,
        filename: 'cartao.csv',
        content: 'Data;Descricao;Montante\n10-11-2026;CREDITO FICTICIO;20,00',
        mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
      });
    const first = await load();
    expect(await imports.confirm(w.h, first.batchId, [{ recordId: first.records[0]!.id, categoryId: w.incomeCategoryId }])).toMatchObject({
      imported: 0,
      skipped: 1,
    });
    const second = await load();
    expect(second.records[0]!.verdict).toBe('NEW');
    expect(
      await imports.confirm(w.h, second.batchId, [{ recordId: second.records[0]!.id, cardLine: 'REFUND', categoryId: w.incomeCategoryId }]),
    ).toMatchObject({ imported: 1 });
  });
});

describe('a transfer never settles a card: it goes through a payment (decision C9)', () => {
  const books = async (w: Awaited<ReturnType<typeof world>>) => {
    const balances = await accounts.listWithBalances(w.h, { role: 'OWNER', personId: null });
    const categories = await prisma.posting.findMany({
      where: { categoryId: { not: null }, transaction: { householdId: w.h, status: { not: 'CANCELLED' } } },
    });
    return {
      bank: two(balances.find((a) => a.id === w.bank)!.balance),
      card: two(await w.debt()),
      incomeAndExpense: categories.map((p) => p.amount.toFixed(2)).sort(),
    };
  };
  /** Debt = what the statements still ask for, less the credit at the end of the chain. */
  const coherent = async (w: Awaited<ReturnType<typeof world>>) => {
    const chain = await w.chain();
    const owed = sumAmounts(chain.map((row) => row[4]!));
    const credit = new Prisma.Decimal(chain.at(-1)?.[5] ?? 0);
    expect(two(await w.debt())).toBe(credit.minus(owed).toFixed(2));
  };
  const pay = (w: Awaited<ReturnType<typeof world>>, amount: string, extra: Record<string, unknown> = {}) =>
    transactions.payCardStatement(w.h, { cardId: w.card, fromAccountId: w.bank, amount, date: day('2026-11-25'), ...extra });

  it('refuses a transfer into a card, also between currencies, writing nothing', async () => {
    const w = await world('C9-REFUSE');
    await w.buy('100');
    const brl = (
      await accounts.create(w.h, {
        name: 'Banco BRL',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'BRL',
        openingBalance: '500',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    const before = await books(w);
    for (const input of [
      { fromAccountId: w.bank, amount: '10', currency: 'EUR' },
      { fromAccountId: brl, amount: '60', currency: 'BRL', receivedAmount: '10', receivedCurrency: 'EUR' },
    ]) {
      await expect(
        await refusalOf(
          transactions.createTransfer(w.h, { ...input, toAccountId: w.cardAccount, date: day('2026-11-25'), description: 't' }),
        ),
      ).toMatch(/pagamento do cartão/);
    }
    expect(await books(w)).toEqual(before);
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'TRANSFER' } })).toBe(0);
  });

  it('partial payments: bank, debt and statement move together, with no income or expense', async () => {
    const w = await world('C9-PARTIAL');
    await w.buy('100');
    const before = await books(w);
    await pay(w, '30');
    await pay(w, '20');
    expect(await books(w)).toEqual({ ...before, bank: new Prisma.Decimal(before.bank).minus(50).toFixed(2), card: '-50.00' });
    expect((await w.chain())[0]!.slice(1, 7)).toEqual(['100.00', '50.00', '0.00', '50.00', '0.00', 'PARTIALLY_PAID']);
    await coherent(w);
  });

  it('above what is owed: refused without confirmation; confirmed, the excess pays what follows', async () => {
    const w = await world('C9-EXCESS');
    const nov = await w.buy('100');
    await w.buy('80', '2026-12-04');
    await expect(await refusalOf(pay(w, '150'))).toMatch(/confirme que o excedente/);
    await pay(w, '150', { allowExcess: true });
    expect((await w.chain()).map((r) => r.slice(1, 6))).toEqual([
      ['100.00', '150.00', '0.00', '0.00', '50.00'],
      ['80.00', '0.00', '50.00', '30.00', '0.00'],
    ]);
    expect((await w.statement(nov.cardStatementId!)).status).toBe('PAID');
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'CARD_PAYMENT' } })).toBe(1);
    await coherent(w);
  });

  it('never overpays a later statement while an older one still owes', async () => {
    const w = await world('C9-OLDER');
    await w.buy('100');
    const dec = await w.buy('80', '2026-12-04');
    await expect(await refusalOf(pay(w, '90', { statementId: dec.cardStatementId, allowExcess: true }))).toMatch(/fatura anterior/);
    await pay(w, '80', { statementId: dec.cardStatementId });
    await coherent(w);
  });

  it('in advance with nothing owed: placed on the last closed cycle, so later and late-recorded purchases use it', async () => {
    for (const purchaseFirst of [false, true]) {
      const w = await world('C9-ADVANCE');
      await expect(await refusalOf(pay(w, '70'))).toMatch(/antecipado/);
      await pay(w, '70', { allowExcess: true });
      expect((await w.chain())[0]!.slice(0, 6)).toEqual(['2026-11-20', '0.00', '70.00', '0.00', '0.00', '70.00']);
      // One purchase of the cycle already closed, imported late, and one of the open cycle.
      const late = () => w.buy('25', '2026-11-18');
      const next = () => w.buy('60', '2026-11-28');
      for (const step of purchaseFirst ? [late, next] : [next, late]) await step();
      expect((await w.chain()).map((r) => r.slice(0, 6))).toEqual([
        ['2026-11-20', '25.00', '70.00', '0.00', '0.00', '45.00'],
        ['2026-12-20', '60.00', '0.00', '45.00', '15.00', '0.00'],
      ]);
      await coherent(w);
    }
  });

  it('cancelling an excess payment takes the credit back and restores the bank', async () => {
    const w = await world('C9-CANCEL');
    await w.buy('40');
    const before = await books(w);
    const { id } = await pay(w, '90', { allowExcess: true });
    await w.buy('30', '2026-12-04');
    await transactions.cancel(w.h, id, 'engano');
    expect((await books(w)).bank).toBe(before.bank);
    expect((await w.chain()).map((r) => [r[4], r[5]])).toEqual([
      ['40.00', '0.00'],
      ['30.00', '0.00'],
    ]);
    await coherent(w);
  });

  it('a repeated or simultaneous excess payment is recorded once', async () => {
    const w = await world('C9-IDEMPOTENT');
    await w.buy('40');
    const input = { allowExcess: true, idempotencyKey: newId() };
    const results = await Promise.all([1, 2, 3].map(() => pay(w, '90', input)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'CARD_PAYMENT' } })).toBe(1);
    await expect(await refusalOf(pay(w, '91', input))).toMatch(/dados diferentes/);
  });

  it('reports are the same before and after paying, in full, in part, in advance or above', async () => {
    const w = await world('C9-REPORTS');
    await w.buy('100');
    await w.credit('10');
    const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
    const figures = async () => {
      const month = await reports.monthly(w.h, day('2026-11-15'), { role: 'OWNER', personId: null });
      return JSON.stringify([
        month.income,
        month.expenses,
        month.grossExpenses,
        month.refunds,
        month.net,
        month.byCurrency,
        month.expensesByCategory,
      ]);
    };
    const before = await figures();
    await pay(w, '40');
    await pay(w, '90', { allowExcess: true });
    await pay(w, '15', { allowExcess: true });
    expect(await figures()).toBe(before);
    await coherent(w);
  });
});

describe('card payments in imports and reconciliation (decision C9)', () => {
  const mapping = {
    date: 'Data',
    description: 'Descricao',
    amount: 'Montante',
    dateFormat: 'DMY' as const,
    decimalSeparator: ',' as const,
  };
  const upload = (w: Awaited<ReturnType<typeof world>>, accountId: string, ...lines: string[]) =>
    imports.createBatch(w.h, { accountId, filename: 'x.csv', content: ['Data;Descricao;Montante', ...lines].join('\n'), mapping });
  const bankBalance = async (w: Awaited<ReturnType<typeof world>>) =>
    two((await accounts.listWithBalances(w.h, { role: 'OWNER', personId: null })).find((a) => a.id === w.bank)!.balance);

  it('an imported payment above the debt, or in advance, needs the confirmation', async () => {
    const w = await world('C9-IMPORT');
    const { cardStatementId } = await w.buy('50');
    const batch = await upload(w, w.cardAccount, '25-11-2026;PAGAMENTO;80,00', '26-11-2026;PAGAMENTO ADIANTADO;12,00');
    const [first, second] = [...batch.records].sort((a, b) => a.lineNumber - b.lineNumber);
    const base = { cardLine: 'PAYMENT' as const, paymentFromAccountId: w.bank };
    const refused = await imports.confirm(w.h, batch.batchId, [{ recordId: first!.id, ...base, statementId: cardStatementId! }]);
    expect(refused.errors[0]!.message).toMatch(/excedente/);
    expect(
      await imports.confirm(w.h, batch.batchId, [
        { recordId: first!.id, ...base, statementId: cardStatementId!, allowExcess: true },
        { recordId: second!.id, ...base, allowExcess: true },
      ]),
    ).toMatchObject({ imported: 2, errors: [] });
    expect(await bankBalance(w)).toBe('4908.00');
    expect(two(await w.debt())).toBe('42.00');
  });

  it('card file first: the bank line joins the payment, and neither file can be imported again', async () => {
    const w = await world('C9-CARDFIRST');
    const { cardStatementId } = await w.buy('50');
    const card = await upload(w, w.cardAccount, '25-11-2026;PAGAMENTO;50,00');
    await imports.confirm(w.h, card.batchId, [
      { recordId: card.records[0]!.id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: cardStatementId! },
    ]);
    const bank = await upload(w, w.bank, '26-11-2026;DEBITO CARTAO FICTICIO;-50,00');
    const payment = await prisma.transaction.findFirstOrThrow({ where: { householdId: w.h, kind: 'CARD_PAYMENT' } });
    expect(bank.records[0]!.recordedCardPayment).toEqual({ linkTo: payment.id });
    const again = await imports.confirm(w.h, bank.batchId, [{ recordId: bank.records[0]!.id, categoryId: w.expenseCategoryId }]);
    expect(again.errors[0]!.message).toMatch(/Possível duplicado/);
    const bankAgain = await upload(w, w.bank, '26-11-2026;DEBITO CARTAO FICTICIO;-50,00');
    expect(
      await imports.confirm(w.h, bankAgain.batchId, [{ recordId: bankAgain.records[0]!.id, linkToTransactionId: payment.id }]),
    ).toMatchObject({ imported: 1 });
    // Both statements now stand for the one movement.
    expect((await upload(w, w.bank, '26-11-2026;DEBITO CARTAO FICTICIO;-50,00')).records[0]!.verdict).toBe('EXACT');
    expect((await upload(w, w.cardAccount, '25-11-2026;PAGAMENTO;50,00')).records[0]!.verdict).toBe('EXACT');
    expect(await bankBalance(w)).toBe('4950.00');
  });

  it('manual payment first: the bank line links to it, and only a stated separate movement creates another', async () => {
    const w = await world('C9-MANUALFIRST');
    const { cardStatementId } = await w.buy('50');
    const paid = await w.pay('50', cardStatementId!);
    const bank = await upload(w, w.bank, '26-11-2026;DEBITO CARTAO FICTICIO;-50,00');
    const recordId = bank.records[0]!.id;
    expect(bank.records[0]!.recordedCardPayment).toEqual({ linkTo: paid.id });
    const duplicate = await imports.confirm(w.h, bank.batchId, [{ recordId, categoryId: w.expenseCategoryId }]);
    expect(duplicate.errors[0]!.message).toMatch(/Ligue a linha/);
    expect(await imports.confirm(w.h, bank.batchId, [{ recordId, linkToTransactionId: paid.id }])).toMatchObject({ imported: 1 });
    expect(await bankBalance(w)).toBe('4950.00');
    const other = await upload(w, w.bank, '27-11-2026;OUTRA COMPRA IGUAL;-50,00');
    expect(
      // About a recorded payment, not about an imported line.
      await imports.confirm(w.h, other.batchId, [
        { recordId: other.records[0]!.id, categoryId: w.expenseCategoryId, notRecordedMovement: true },
      ]),
    ).toMatchObject({ imported: 1 });
  });

  it('bank file first: paying again from the card file is refused until the expense is dealt with', async () => {
    const w = await world('C9-BANKFIRST');
    const { cardStatementId } = await w.buy('50');
    const bank = await upload(w, w.bank, '25-11-2026;DEBITO CARTAO FICTICIO;-50,00');
    await imports.confirm(w.h, bank.batchId, [{ recordId: bank.records[0]!.id, categoryId: w.expenseCategoryId }]);
    const card = await upload(w, w.cardAccount, '25-11-2026;PAGAMENTO;50,00');
    const choice = {
      recordId: card.records[0]!.id,
      cardLine: 'PAYMENT' as const,
      paymentFromAccountId: w.bank,
      statementId: cardStatementId!,
    };
    const refused = await imports.confirm(w.h, card.batchId, [choice]);
    expect(refused.errors[0]!.message).toMatch(/já existe uma despesa/);
    const expense = await prisma.transaction.findFirstOrThrow({ where: { householdId: w.h, importedRecordId: bank.records[0]!.id } });
    await transactions.cancel(w.h, expense.id, 'era o pagamento do cartão');
    expect(await imports.confirm(w.h, card.batchId, [choice])).toMatchObject({ imported: 1 });
    expect(await bankBalance(w)).toBe('4950.00');
  });

  it('after reconciling, each file is still recognised, also by a bank identifier (D16)', async () => {
    const w = await world('C9-AFTERPAIR');
    const { cardStatementId } = await w.buy('50');
    const bankFile = () => upload(w, w.bank, '25-11-2026;DEBITO CARTAO FICTICIO;-50,00');
    const cardFile = () => upload(w, w.cardAccount, '25-11-2026;CREDITO RECEBIDO FICTICIO;50,00');
    const bank = await bankFile();
    await imports.confirm(w.h, bank.batchId, [{ recordId: bank.records[0]!.id, categoryId: w.expenseCategoryId }]);
    const card = await cardFile();
    await imports.confirm(w.h, card.batchId, [{ recordId: card.records[0]!.id, cardLine: 'REFUND', categoryId: w.incomeCategoryId }]);
    const side = async (recordId: string) =>
      (await prisma.transaction.findFirstOrThrow({ where: { householdId: w.h, importedRecordId: recordId } })).id;
    const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);
    const { transferId } = await pairing.pair(
      w.h,
      await side(bank.records[0]!.id),
      await side(card.records[0]!.id),
      undefined,
      cardStatementId,
    );

    expect(await prisma.importedRecordLink.count({ where: { transactionId: transferId } })).toBe(2);
    for (const file of [bankFile, cardFile]) {
      const again = await file();
      expect(again.records[0]!.verdict).toBe('EXACT');
      const result = await imports.confirm(w.h, again.batchId, [
        { recordId: again.records[0]!.id, categoryId: w.expenseCategoryId, cardLine: file === cardFile ? 'REFUND' : undefined },
      ]);
      expect(result.imported).toBe(0);
    }
    expect(await bankBalance(w)).toBe('4950.00');

    // The payment is undone through its pair (FIN-019), which gives each line back to its original:
    // cancelling those frees the lines, and either file can be imported again.
    await expect(transactions.cancel(w.h, transferId, 'engano')).rejects.toMatchObject({ status: 400 });
    await pairing.unpair(w.h, transferId, 'engano');
    for (const file of [bankFile, cardFile]) expect((await file()).records[0]!.verdict).toBe('EXACT');
    for (const record of [bank.records[0]!.id, card.records[0]!.id]) await transactions.cancel(w.h, await side(record), 'engano');
    for (const file of [bankFile, cardFile]) expect((await file()).records[0]!.verdict).toBe('NEW');
  });

  it('the migration backfill gives older pairs the lines of both originals', async () => {
    const w = await world('D16-BACKFILL');
    const other = (
      await accounts.create(w.h, {
        name: 'Poupança',
        kind: 'ASSET',
        type: 'SAVINGS',
        currency: 'EUR',
        openingBalance: '0',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    const out = await upload(w, w.bank, '10-11-2026;ENVIO;-30,00');
    await imports.confirm(w.h, out.batchId, [{ recordId: out.records[0]!.id, categoryId: w.expenseCategoryId }]);
    const into = await upload(w, other, '10-11-2026;RECEBIDO;30,00');
    await imports.confirm(w.h, into.batchId, [{ recordId: into.records[0]!.id, categoryId: w.incomeCategoryId }]);
    const side = async (recordId: string) =>
      (await prisma.transaction.findFirstOrThrow({ where: { householdId: w.h, importedRecordId: recordId } })).id;
    const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);
    const { transferId } = await pairing.pair(w.h, await side(out.records[0]!.id), await side(into.records[0]!.id));
    // As the data was before the migration.
    await prisma.importedRecordLink.deleteMany({ where: { householdId: w.h } });
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261126290000_imported_record_links/migration.sql'), 'utf8');
    await replayMigrationSql(prisma, sql.slice(sql.indexOf('INSERT INTO "imported_record_links"')));
    expect(
      (await prisma.importedRecordLink.findMany({ where: { transactionId: transferId } })).map((l) => l.importedRecordId).sort(),
    ).toEqual([out.records[0]!.id, into.records[0]!.id].sort());
  });

  it('reconciliation pays above the debt only with the confirmation, and can pay in advance', async () => {
    const w = await world('C9-PAIR');
    const { cardStatementId } = await w.buy('40');
    const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);
    const sides = async (amount: string) => ({
      debit: (
        await transactions.createExpense(w.h, {
          accountId: w.bank,
          categoryId: w.expenseCategoryId,
          amount,
          currency: 'EUR',
          date: day('2026-11-25'),
          description: 'Débito',
        })
      ).id,
      credit: (await w.credit(amount, '2026-11-25')).id,
    });
    const first = await sides('60');
    await expect(await refusalOf(pairing.pair(w.h, first.debit, first.credit, undefined, cardStatementId))).toMatch(/excedente/);
    await pairing.pair(w.h, first.debit, first.credit, undefined, cardStatementId, true);
    const second = await sides('15');
    await pairing.pair(w.h, second.debit, second.credit, undefined, undefined, true);
    expect(two(await w.debt())).toBe('35.00');
    expect(await bankBalance(w)).toBe('4925.00');
  });
});

describe('audit of 26/11: money core', () => {
  const mapping = {
    date: 'Data',
    description: 'Descricao',
    amount: 'Montante',
    dateFormat: 'DMY' as const,
    decimalSeparator: ',' as const,
  };
  const upload = (
    w: Awaited<ReturnType<typeof world>>,
    accountId: string,
    lines: string[],
    extra: Record<string, string> = {},
    header = 'Data;Descricao;Montante',
  ) =>
    imports.createBatch(w.h, { accountId, filename: 'a.csv', content: [header, ...lines].join('\n'), mapping: { ...mapping, ...extra } });

  it('a long installment plan never hides the statements due now', async () => {
    const w = await world('AUD-LONG');
    await transactions.createInstallmentPurchase(w.h, {
      cardId: w.card,
      categoryId: w.expenseCategoryId,
      totalAmount: '3600',
      installmentCount: 36,
      currency: 'EUR',
      purchaseDate: day('2026-11-04'),
      description: 'Longo',
    });
    const listed = await cards.listStatements(w.h, w.card, { role: 'OWNER', personId: null });
    expect([listed.length, listed.at(-1)!.closingDate]).toEqual([36, '2026-11-20']);
  });

  it('bank file first and linked, card file second: the card line joins it, never a second payment', async () => {
    const w = await world('AUD-DOUBLE');
    const { cardStatementId } = await w.buy('200');
    const paid = await w.pay('50', cardStatementId!);
    const bank = await upload(w, w.bank, ['25-11-2026;DEBITO CARTAO;-50,00']);
    await imports.confirm(w.h, bank.batchId, [{ recordId: bank.records[0]!.id, linkToTransactionId: paid.id }]);
    const card = await upload(w, w.cardAccount, ['25-11-2026;PAGAMENTO;50,00']);
    const recordId = card.records[0]!.id;
    expect(card.records[0]!.cardCredit).toMatchObject({ existingPayment: { transactionId: paid.id }, suggestion: { kind: 'PAYMENT' } });
    const again = await imports.confirm(w.h, card.batchId, [
      { recordId, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: cardStatementId! },
    ]);
    expect(again.errors[0]!.message).toMatch(/Possível duplicado/);
    expect(await imports.confirm(w.h, card.batchId, [{ recordId, cardLine: 'PAYMENT', linkToTransactionId: paid.id }])).toMatchObject({
      imported: 1,
    });
    expect(await prisma.transaction.count({ where: { householdId: w.h, kind: 'CARD_PAYMENT' } })).toBe(1);
  });

  it('two previews of one file confirmed one after the other, or together, move the money once', async () => {
    for (const together of [false, true]) {
      const w = await world('AUD-TWICE');
      const lines = ['10-11-2026;LOJA FICTICIA;-10,00', '10-11-2026;LOJA FICTICIA;-10,00'];
      const [one, two_] = [await upload(w, w.bank, lines), await upload(w, w.bank, lines)];
      // Equal lines of one file are both real; the second preview adds nothing.
      const confirm = (batch: typeof one) =>
        imports.confirm(
          w.h,
          batch.batchId,
          batch.records.map((r) => ({ recordId: r.id, categoryId: w.expenseCategoryId, separateMovement: false })),
        );
      if (together) await Promise.all([confirm(one), confirm(two_)]);
      else {
        await confirm(one);
        await confirm(two_);
      }
      expect(await prisma.transaction.count({ where: { householdId: w.h } })).toBe(2);
    }
  });

  it('refuses a category of the wrong side and a line in another currency, on bank and card', async () => {
    const w = await world('AUD-RULES');
    const batch = await upload(
      w,
      w.bank,
      ['10-11-2026;ENTRADA;10,00;EUR', '11-11-2026;SAIDA;-10,00;EUR', '12-11-2026;DOLARES;-10,00;USD'],
      { currency: 'Moeda' },
      'Data;Descricao;Montante;Moeda',
    );
    const [income, expense, dollars] = [...batch.records].sort((a, b) => a.lineNumber - b.lineNumber);
    const result = await imports.confirm(w.h, batch.batchId, [
      { recordId: income!.id, categoryId: w.expenseCategoryId },
      { recordId: expense!.id, categoryId: w.incomeCategoryId },
      { recordId: dollars!.id, categoryId: w.expenseCategoryId },
    ]);
    expect(result.imported).toBe(0);
    expect(result.errors.map((e) => e.message)).toEqual([
      expect.stringMatching(/categoria de receita/),
      expect.stringMatching(/categoria de despesa/),
      expect.stringMatching(/USD e a conta em EUR/),
    ]);
    expect(await prisma.transaction.count({ where: { householdId: w.h } })).toBe(0);
  });

  it('two lines linked to one movement at the same time: one wins and nothing is left half done', async () => {
    for (let round = 0; round < 5; round++) {
      const w = await world('AUD-LINK');
      const expense = await transactions.createExpense(w.h, {
        accountId: w.bank,
        categoryId: w.expenseCategoryId,
        amount: '10',
        currency: 'EUR',
        date: day('2026-11-10'),
        description: 'x',
      });
      const batches = [await upload(w, w.bank, ['10-11-2026;PRIMEIRA;-10,00']), await upload(w, w.bank, ['11-11-2026;SEGUNDA;-10,00'])];
      const results = await Promise.all(
        batches.map((b) => imports.confirm(w.h, b.batchId, [{ recordId: b.records[0]!.id, linkToTransactionId: expense.id }])),
      );
      expect(results.reduce((s, r) => s + r.imported, 0)).toBe(1);
      const records = await prisma.importedRecord.findMany({
        where: { batchId: { in: batches.map((b) => b.batchId) } },
        include: { transaction: true },
      });
      expect(records.filter((r) => r.isImported).map((r) => r.transaction?.id)).toEqual([expense.id]);
    }
  });
});
