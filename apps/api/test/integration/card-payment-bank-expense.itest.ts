/**
 * A card statement paid after its bank debit was already imported as an expense.
 * The payment must not go through in silence, must never book the bank twice, and
 * must never count the card purchases again. Synthetic data only, real PostgreSQL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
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

/** A bank account, and a card whose 300 EUR purchase is on one statement. */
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
  const purchase = await transactions.createExpense(H.householdId, {
    cardId,
    categoryId: H.expenseCategoryId,
    amount: '300',
    currency: 'EUR',
    date: day('2026-11-04'),
    description: 'Compra sintetica',
  });
  const statementId = purchase.cardStatementId!;
  const importLine = (line: string) =>
    imports.createBatch(H.householdId, { accountId: bank, filename: 'synthetic.csv', content: csv(line), mapping: MAPPING });
  /** The bank debit imported as an ordinary expense, the way a person confirms it. */
  const importBankExpense = async (line: string) => {
    const batch = await importLine(line);
    await imports.confirm(H.householdId, batch.batchId, [{ recordId: batch.records[0]!.id, categoryId: H.expenseCategoryId }]);
    return batch.records[0]!.id;
  };
  const pay = (extra: Record<string, unknown> = {}) =>
    transactions.payCardStatement(H.householdId, {
      cardId,
      fromAccountId: bank,
      amount: '100',
      date: day('2026-11-24'),
      statementId,
      ...extra,
    } as never);
  /** Active movements that took this amount out of the account. */
  const outflows = (accountId: string, amount: string) =>
    prisma.posting.count({
      where: { accountId, amount, transaction: { householdId: H.householdId, status: { not: 'CANCELLED' } } },
    });
  /** Active expenses of the bank account: what a monthly report would count as spent. */
  const bankExpenses = async () => {
    const rows = await prisma.posting.findMany({
      where: {
        accountId: bank,
        transaction: { householdId: H.householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' } },
      },
      select: { amount: true },
    });
    return sumAmounts(rows.map((r) => r.amount)).toFixed(2);
  };
  /** Spend: the category leg of every active expense of the household (the other leg is the money). */
  const householdSpend = async () => {
    const rows = await prisma.posting.findMany({
      where: {
        categoryId: { not: null },
        transaction: { householdId: H.householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' } },
      },
      select: { amount: true },
    });
    return sumAmounts(rows.map((r) => r.amount)).toFixed(2);
  };
  const outstanding = async () => {
    const s = await prisma.cardStatement.findUniqueOrThrow({ where: { id: statementId } });
    return s;
  };
  return { ...H, bank, cardId, statementId, importBankExpense, pay, outflows, bankExpenses, householdSpend, outstanding };
}

describe('card payment over an imported bank expense (IMP-008 reverse order)', () => {
  it('RED: a payment does not go through in silence while the same debit is an imported expense', async () => {
    const W = await world('CPE-SILENT');
    const expenseRecordId = await W.importBankExpense('2026-11-24,Pagamento fatura cartao,-100.00');
    expect(expenseRecordId).toBeTruthy();

    // The person is alerted, and nothing is written.
    await expect(W.pay()).rejects.toBeInstanceOf(ConflictException);
    expect(await W.outflows(W.bank, '-100')).toBe(1);
    expect(await prisma.transaction.count({ where: { householdId: W.householdId, kind: 'CARD_PAYMENT' } })).toBe(0);
  });

  it('associating the existing expense books the bank once and keeps the card purchases as the only spend', async () => {
    const W = await world('CPE-LINK');
    const batch = await W.importBankExpense('2026-11-24,Pagamento fatura cartao,-100.00');
    const expense = await prisma.transaction.findFirstOrThrow({
      where: { householdId: W.householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' }, postings: { some: { accountId: W.bank } } },
    });

    const payment = await W.pay({ linkToTransactionId: expense.id });

    expect(await W.outflows(W.bank, '-100')).toBe(1);
    expect(await W.bankExpenses()).toBe('0.00');
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: expense.id } })).status).toBe('CANCELLED');
    // The purchases remain the only expense; the statement is paid.
    const statement = await W.outstanding();
    expect(statement.paidAmount.toString()).toBe('100');
    // Spend = the 300 purchases only: the debit is not counted a second time.
    expect(await W.householdSpend()).toBe('300.00');
    // Traceability: the imported line still points to the movement that replaced it, and to the payment.
    const link = await prisma.importedRecordLink.findUnique({ where: { importedRecordId: batch } });
    expect(link?.transactionId).toBe(payment.id);
    const audit = await prisma.auditEvent.count({
      where: { householdId: W.householdId, action: 'transaction.cancelled', entityId: expense.id },
    });
    expect(audit).toBe(1);
  });

  it('a declared distinct movement is kept next to the payment, with no association', async () => {
    const W = await world('CPE-SEPARATE');
    await W.importBankExpense('2026-11-24,Transferencia outra,-100.00');

    await W.pay({ separateMovement: true });

    expect(await W.outflows(W.bank, '-100')).toBe(2);
    expect(await W.bankExpenses()).toBe('-100.00');
  });

  it('an expense of another household is never offered nor linked', async () => {
    const W = await world('CPE-ISO-A');
    const other = await world('CPE-ISO-B');
    await other.importBankExpense('2026-11-24,Pagamento outro,-100.00');
    const foreign = await prisma.transaction.findFirstOrThrow({
      where: { householdId: other.householdId, kind: 'EXPENSE' },
    });

    await expect(W.pay({ linkToTransactionId: foreign.id })).rejects.toThrow();
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: foreign.id } })).status).not.toBe('CANCELLED');
    expect(await prisma.transaction.count({ where: { householdId: W.householdId, kind: 'CARD_PAYMENT' } })).toBe(0);
  });
});
