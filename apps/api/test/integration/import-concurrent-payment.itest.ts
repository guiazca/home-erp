/**
 * IMP-009: Linha do banco e linha do cartão confirmadas juntas tiram o dinheiro duas vezes.
 *
 * RED test: When a bank line is imported as an expense AND the same payment is imported
 * as a card payment simultaneously, the money should leave the account only once.
 *
 * The problem occurs because:
 * 1. importCardPayment locks accountId (source) and cardAccount
 * 2. confirm (expense) locks only accountId
 * 3. If cardAccount ≠ accountId, they can proceed in parallel without conflict
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService, type PreviewRecord } from '../../src/imports/imports.service';
import { newId } from '../../src/shared/id';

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
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const csv = (...lines: string[]) => `date,description,amount\n${lines.join('\n')}\n`;

/** Bank and card accounts. */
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
  const cardId = (
    await cards.create(H.householdId, { name: 'Cartao', currency: 'EUR', closingDay: 20, dueDay: 28 })
  ).id;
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

  const statementId = (await buy('300', 'Purchase')).cardStatementId!;

  const load = (accountId: string, ...lines: string[]) =>
    imports.createBatch(H.householdId, {
      accountId,
      filename: 'synthetic.csv',
      content: csv(...lines),
      mapping: MAPPING,
    });

  const payLine = (record: PreviewRecord) => ({
    recordId: record.id,
    cardLine: 'PAYMENT' as const,
    paymentFromAccountId: bank,
    statementId,
  });

  /** Count money out of an account. */
  const movedOut = (accountId: string, amount: string) =>
    prisma.posting.count({
      where: {
        accountId,
        amount: { equals: amount },
        transaction: { householdId: H.householdId, status: { not: 'CANCELLED' } },
      },
    });

  return { ...H, bank, cardId, cardAccount, statementId, load, payLine, movedOut };
}

describe('concurrent bank line and card payment (IMP-009)', () => {
  it('REDtest: a 100 EUR bank debit and a 100 EUR card payment do not double-debit', async () => {
    for (let round = 0; round < 10; round++) {
      const W = await world(`IMP-009-RED-${round}`);

      // Load a bank debit (expense line)
      const bankBatch = await W.load(W.bank, '2026-11-24,Card payment,-100.00');

      // Load a card payment (positive line = payment)
      const cardBatch = await W.load(W.cardAccount, '2026-11-24,Card payment,100.00');

      // Confirm both simultaneously
      const [bankResult, cardResult] = await Promise.all([
        imports.confirm(W.householdId, bankBatch.batchId, [
          { recordId: bankBatch.records[0]!.id, categoryId: W.expenseCategoryId },
        ]),
        imports.confirm(W.householdId, cardBatch.batchId, [W.payLine(cardBatch.records[0]!)]),
      ]);

      // KEY INVARIANT: Money should leave the bank account exactly once,
      // not twice (one from bank debit + one from card payment source)
      const debitsOut = await W.movedOut(W.bank, '-100');

      // This is the RED test failure condition for IMP-009:
      // Currently this might be 2 (the bug), should be 1 (fix)
      expect(debitsOut).toBe(1);

      // Also verify that one import succeeded and one failed with error
      const imported = [bankResult.imported, cardResult.imported].sort();
      expect(imported).toEqual([0, 1]);
      expect([bankResult.errors.length, cardResult.errors.length]).toContain(1);
    }
  });
});
