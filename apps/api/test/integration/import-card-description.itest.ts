import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService, type PreviewRecord } from '../../src/modules/finance/imports/imports.service';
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

describe('card payment created from a statement line (TRC-021)', () => {
  it('records the description shown in the preview', async () => {
    const H = await makeHousehold(prisma, 'TRC021');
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
    const purchase = await transactions.createExpense(H.householdId, {
      cardId,
      categoryId: H.expenseCategoryId,
      amount: '300',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'Compra sintetica',
    });
    const batch = await imports.createBatch(H.householdId, {
      accountId: cardAccount,
      filename: 'synthetic.csv',
      content: 'date,description,amount\n2026-11-25,Pagamento recebido sintetico,100.00\n',
      mapping: { date: 'date', description: 'description', amount: 'amount' },
    });

    const result = await imports.confirm(H.householdId, batch.batchId, [
      { recordId: batch.records[0]!.id, cardLine: 'PAYMENT', paymentFromAccountId: bank, statementId: purchase.cardStatementId! },
    ]);

    expect(result.errors).toEqual([]);
    const payment = await prisma.transaction.findFirstOrThrow({ where: { householdId: H.householdId, kind: 'CARD_PAYMENT' } });
    expect(payment.description).toBe(batch.records[0]!.description);
  });
});
