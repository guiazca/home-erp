/**
 * Confirmations against each other and against manual writes (QA-001 IMP-008,
 * IMP-009, the currency part of TRC-019) on a real PostgreSQL. Synthetic data
 * only. Every race runs several rounds, each in a new household, and the money
 * is checked by querying the ledger, not by trusting the answers. A deadlock or
 * any other server error rejects the call and fails the round.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold, unbalancedMovements } from './helpers';
import { ImportsService, type PreviewRecord } from '../../src/modules/finance/imports/imports.service';
import { newId } from '../../src/shared/id';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(),
  get: () => Promise.resolve(Buffer.from('')),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
// Whatever the race, the books close: every movement to zero in each currency.
afterEach(async () => {
  expect(await unbalancedMovements(prisma)).toEqual([]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const ROUNDS = 8;
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const csv = (...lines: string[]) => `date,description,amount\n${lines.join('\n')}\n`;
const later = <T>(ms: number, call: () => Promise<T>) =>
  new Promise<T>((resolve, reject) => setTimeout(() => call().then(resolve, reject), ms));

/** A bank account and a card owing 300 on one statement. */
async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const bank = (
    await accounts.create(H.householdId, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const cardId = (await cards.create(H.householdId, { name: 'Cartao sintetico', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: cardId } })).accountId;
  const buy = (amount: string, description: string) =>
    transactions.createExpense(H.householdId, {
      cardId,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-04'),
      description,
    });
  const statementId = (await buy('300', 'Compra sintetica')).cardStatementId!;
  const load = (accountId: string, ...lines: string[]) =>
    imports.createBatch(H.householdId, { accountId, filename: 'synthetic.csv', content: csv(...lines), mapping: MAPPING });
  const payLine = (record: PreviewRecord) => ({
    recordId: record.id,
    cardLine: 'PAYMENT' as const,
    paymentFromAccountId: bank,
    statementId,
  });
  const manualPayment = () =>
    transactions.payCardStatement(H.householdId, {
      cardId,
      fromAccountId: bank,
      amount: '100',
      date: day('2026-11-24'),
      statementId,
    });
  /** Active movements that took this exact amount out of (or into) an account. */
  const moved = (accountId: string, amount: string) =>
    prisma.posting.count({
      where: { accountId, amount, transaction: { householdId: H.householdId, status: { not: 'CANCELLED' } } },
    });
  return { ...H, bank, cardId, cardAccount, statementId, buy, load, payLine, manualPayment, moved };
}

describe('the bank line and the card line of one payment, together (IMP-009)', () => {
  it('takes the money out of the bank once', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`LOCK-009-${round}`);
      const bank = await W.load(W.bank, '2026-11-24,Debito cartao sintetico,-100.00');
      const card = await W.load(W.cardAccount, '2026-11-24,Pagamento sintetico,100.00');
      const calls = [
        () => imports.confirm(W.householdId, bank.batchId, [{ recordId: bank.records[0]!.id, categoryId: W.expenseCategoryId }]),
        () => imports.confirm(W.householdId, card.batchId, [W.payLine(card.records[0]!)]),
      ];
      if (round % 2) calls.reverse();

      const results = await Promise.all(calls.map((call) => call()));

      expect(await W.moved(W.bank, '-100')).toBe(1);
      expect(results.map((r) => r.imported).sort()).toEqual([0, 1]);
      expect(results.flatMap((r) => r.errors)).toHaveLength(1);
    }
  });
});

describe('the same card payment line from two previews (IMP-008)', () => {
  it('pays once, round after round', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`LOCK-008-${round}`);
      const line = '2026-11-24,Pagamento sintetico,100.00';
      const batches = [await W.load(W.cardAccount, line), await W.load(W.cardAccount, line)];

      const results = await Promise.all(batches.map((b) => imports.confirm(W.householdId, b.batchId, [W.payLine(b.records[0]!)])));

      expect(await W.moved(W.cardAccount, '100')).toBe(1);
      expect(await W.moved(W.bank, '-100')).toBe(1);
      expect(results.map((r) => r.imported).sort()).toEqual([0, 1]);
    }
  });
});

describe('a confirmation against manual writes', () => {
  it('against a manual card payment: both finish, and a refused line paid nothing', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`LOCK-PAY-${round}`);
      const card = await W.load(W.cardAccount, '2026-11-24,Pagamento sintetico,100.00');

      const [result] = await Promise.all([
        later(round % 4, () => imports.confirm(W.householdId, card.batchId, [W.payLine(card.records[0]!)])),
        later((round + 2) % 4, W.manualPayment),
      ]);

      // Manual entry is not checked for duplicates: it adds one. The import adds one only if it saw none.
      expect(await W.moved(W.bank, '-100')).toBe(1 + result.imported);
      if (result.imported === 0) expect(result.errors[0]!.message).toMatch(/Possível duplicado/);
    }
  });

  it('against manual card purchases and a payment while importing card charges: no deadlock', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`LOCK-CARD-${round}`);
      const batch = await W.load(W.cardAccount, '2026-11-05,Loja A,-11.00', '2026-11-06,Loja B,-12.00', '2026-11-07,Loja C,-13.00');

      const [result] = await Promise.all([
        imports.confirm(
          W.householdId,
          batch.batchId,
          batch.records.map((r) => ({ recordId: r.id, categoryId: W.expenseCategoryId })),
        ),
        later(round % 3, () => W.buy('21', 'Compra manual A')),
        later(round % 5, W.manualPayment),
        later(round % 7, () => W.buy('22', 'Compra manual B')),
      ]);

      expect(result).toMatchObject({ imported: 3, errors: [] });
      // 300 + 36 imported + 43 manual - 100 paid.
      const owed = await prisma.posting.aggregate({
        where: { accountId: W.cardAccount, transaction: { householdId: W.householdId, status: { not: 'CANCELLED' } } },
        _sum: { amount: true },
      });
      expect(owed._sum.amount!.toString()).toBe('-279');
    }
  });

  it('against manual bank expenses and a card payment from the same account: no deadlock', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`LOCK-BANK-${round}`);
      const batch = await W.load(W.bank, '2026-11-10,Loja A,-11.00', '2026-11-11,Loja B,-12.00');
      const manual = () =>
        transactions.createExpense(W.householdId, {
          accountId: W.bank,
          categoryId: W.expenseCategoryId,
          amount: '31',
          currency: 'EUR',
          date: day('2026-11-12'),
          description: 'Despesa manual',
        });

      const [result] = await Promise.all([
        imports.confirm(
          W.householdId,
          batch.batchId,
          batch.records.map((r) => ({ recordId: r.id, categoryId: W.expenseCategoryId })),
        ),
        later(round % 3, manual),
        later(round % 5, W.manualPayment),
      ]);

      expect(result).toMatchObject({ imported: 2, errors: [] });
      expect(await prisma.posting.count({ where: { accountId: W.bank, transaction: { kind: { in: ['EXPENSE', 'CARD_PAYMENT'] } } } })).toBe(
        4,
      );
    }
  });

  it('against cancelling the movement a line is being linked to, and a card purchase while importing', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`LOCK-CANCEL-${round}`);
      const target = await W.buy('40', 'Compra a ligar');
      const batch = await W.load(W.cardAccount, '2026-11-04,Linha a ligar,-40.00', '2026-11-08,Loja A,-11.00');
      const [first, second] = batch.records;
      const doomed = await W.buy('50', 'Compra a anular');

      const [result] = await Promise.all([
        imports.confirm(W.householdId, batch.batchId, [
          { recordId: first!.id, linkToTransactionId: target.id },
          { recordId: second!.id, categoryId: W.expenseCategoryId },
        ]),
        later(round % 4, () => transactions.cancel(W.householdId, target.id, 'sintetico')),
        later((round + 1) % 4, () => transactions.cancel(W.householdId, doomed.id, 'sintetico')),
      ]);

      // The new charge always enters; the link only if it got there before the cancellation.
      expect(result.imported).toBeGreaterThanOrEqual(1);
      expect(await W.moved(W.cardAccount, '-40')).toBe(0);
      expect(await W.moved(W.cardAccount, '-11')).toBe(1);
      const links = await prisma.reconciliationMatch.count({ where: { transactionId: target.id } });
      expect(links).toBe(result.imported - 1);
    }
  });
});

describe('a benefit card statement against manual top-ups and refunds', () => {
  it('finishes without deadlock and never refunds more than the purchase', async () => {
    const benefits = new BenefitCardsService(prisma, ledger, accounts);
    for (let round = 0; round < ROUNDS; round++) {
      const H = await makeHousehold(prisma, `LOCK-BEN-${round}`);
      const cardId = (
        await benefits.create(H.householdId, {
          name: `Beneficio ${newId().slice(-6)}`,
          currency: 'EUR',
          openingBalance: '100',
          openingBalanceDate: day('2026-01-01'),
        })
      ).id;
      const purchase = await benefits.purchase(H.householdId, cardId, {
        amount: '20',
        categoryId: H.expenseCategoryId,
        date: day('2026-11-01'),
        description: 'Compra sintetica',
      });
      const batch = await imports.createBatch(H.householdId, {
        accountId: cardId,
        filename: 'synthetic.csv',
        content: csv('2026-11-03,Carregamento,50.00', '2026-11-04,Devolucao,15.00'),
        mapping: MAPPING,
      });
      const [topUp, refund] = batch.records;

      const [imported, manualRefund] = await Promise.allSettled([
        imports.confirm(H.householdId, batch.batchId, [
          { recordId: topUp!.id, benefitKind: 'TOP_UP' },
          { recordId: refund!.id, benefitKind: 'REVERSAL', reversalOfTransactionId: purchase.id },
        ]),
        later(round % 4, () => benefits.reverse(H.householdId, cardId, purchase.id, { amount: '15', date: day('2026-11-04') })),
        later((round + 1) % 4, () => benefits.topUp(H.householdId, cardId, { amount: '30', date: day('2026-11-05') })),
      ]);

      expect(imported.status).toBe('fulfilled');
      // 15 + 15 would exceed the 20 of the purchase: exactly one side got there.
      expect(await prisma.transaction.count({ where: { householdId: H.householdId, reversalOfId: purchase.id } })).toBe(1);
      if (manualRefund.status === 'rejected') expect((manualRefund.reason as { status?: number }).status).toBeLessThan(500);
    }
  });
});

describe('linking checks the currency (TRC-019)', () => {
  it('refuses to link a line in another currency, with the reason', async () => {
    const W = await world('LOCK-CURRENCY');
    const manual = await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '9',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Despesa manual',
    });
    const batch = await imports.createBatch(W.householdId, {
      accountId: W.bank,
      filename: 'synthetic.csv',
      content: 'date,description,amount,moeda\n2026-11-12,Linha em reais,-9.00,BRL\n',
      mapping: { ...MAPPING, currency: 'moeda' } as never,
    });

    const result = await imports.confirm(W.householdId, batch.batchId, [
      { recordId: batch.records[0]!.id, linkToTransactionId: manual.id },
    ]);

    expect(result.imported).toBe(0);
    expect(result.errors[0]!.message).toMatch(/moeda/i);
    expect(await prisma.reconciliationMatch.count({ where: { transactionId: manual.id } })).toBe(0);
  });

  it('never suggests a link the confirmation would refuse for its currency', async () => {
    const W = await world('LOCK-CURRENCY-PREVIEW');
    await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '9',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Despesa manual',
    });
    const brl = await imports.createBatch(W.householdId, {
      accountId: W.bank,
      filename: 'synthetic-brl.csv',
      content: 'date,description,amount,moeda\n2026-11-12,Linha em reais,-9.00,BRL\n',
      mapping: { ...MAPPING, currency: 'moeda' } as never,
    });
    const eur = await imports.createBatch(W.householdId, {
      accountId: W.bank,
      filename: 'synthetic-eur.csv',
      content: 'date,description,amount,moeda\n2026-11-12,Linha em euros,-9.00,EUR\n',
      mapping: { ...MAPPING, currency: 'moeda' } as never,
    });

    const brlPreview = await imports.getPreview(W.householdId, brl.batchId, { role: 'OWNER', personId: null });
    const eurPreview = await imports.getPreview(W.householdId, eur.batchId, { role: 'OWNER', personId: null });

    // The same amount in another currency is no candidate; the same currency still is.
    expect(brlPreview.records[0]!.linkCandidate).toBeNull();
    expect(eurPreview.records[0]!.linkCandidate).not.toBeNull();
  });
});

describe('date proximity alone never links (TRC-019)', () => {
  it('imports a line close in date to an equal movement as new, unless the person chooses the link', async () => {
    const W = await world('LOCK-PROXIMITY');
    const manual = await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '9',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Despesa manual',
    });
    const batch = await imports.createBatch(W.householdId, {
      accountId: W.bank,
      filename: 'synthetic-proximity.csv',
      content: 'date,description,amount,moeda\n2026-11-14,Linha proxima,-9.00,EUR\n',
      mapping: { ...MAPPING, currency: 'moeda' } as never,
    });

    // The line is flagged as a possible duplicate (IMP-010): it needs the declaration, and proximity never links.
    const refused = await imports.confirm(W.householdId, batch.batchId, [
      { recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId },
    ]);
    expect(refused.imported).toBe(0);
    expect(refused.errors[0]!.message).toMatch(/^Possível duplicado de movimento registado:/);

    // Nothing is linked by proximity alone: the confirmation takes only what the person chose.
    const result = await imports.confirm(W.householdId, batch.batchId, [
      { recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId, notRecordedMovement: true },
    ]);

    expect(result.imported).toBe(1);
    expect(await prisma.reconciliationMatch.count({ where: { transactionId: manual.id } })).toBe(0);
    expect(await prisma.posting.count({ where: { accountId: W.bank, amount: '-9' } })).toBe(2);
  });
});
