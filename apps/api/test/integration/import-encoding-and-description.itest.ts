/**
 * IMP-021: Original file with accented characters must be preserved byte-perfect.
 * TRC-021: Payment description from imported record must be used, not hardcoded.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/imports/imports.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions: txService } = connect();
const storage = {
  put: vi.fn(() => Promise.resolve()),
  get: vi.fn(() => Promise.resolve(Buffer.from(''))),
  delete: vi.fn(() => Promise.resolve()),
  exists: vi.fn(() => Promise.resolve(true)),
  checksum: vi.fn(() => Promise.resolve('x')),
};

// Capture stored content for verification in IMP-021
let storedContent: Buffer | null = null;
storage.put.mockImplementation((_householdId, _key, content) => {
  storedContent = content;
  return Promise.resolve();
});

const imports = new ImportsService(prisma, ledger, storage as never, cards, txService);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('IMP-021: Original file encoding preservation', () => {
  it('preserves accented characters in original file', async () => {
    const H = await makeHousehold(prisma, 'IMP-021');
    const account = await accounts.create(H.householdId, {
      name: `Conta ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '100.00',
    });

    // CSV with accented characters: "PADARIA SÃO JOÃO"
    const csvContent = 'date,description,amount\n2026-11-01,PADARIA SÃO JOÃO,-5.00\n';

    await imports.createBatch(H.householdId, {
      accountId: account.id,
      filename: 'test.csv',
      content: csvContent,
      mapping: { date: 'date', description: 'description', amount: 'amount' },
    });

    // Verify that stored content preserves accented characters
    expect(storedContent).not.toBeNull();
    const storedString = storedContent!.toString('utf8');
    expect(storedString).toContain('SÃO');
    expect(storedString).toContain('JOÃO');
    expect(storedString).not.toContain('S?O');
    expect(storedString).not.toContain('JO?O');
  });
});

describe('TRC-021: Imported payment description', () => {
  it('uses description from imported record for card payments', async () => {
    const H = await makeHousehold(prisma, 'TRC-021');

    // Create account and card
    const account = await accounts.create(H.householdId, {
      name: `Conta ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000.00',
    });

    const cardId = await cards.create(H.householdId, {
      accountId: account.id,
      name: 'Cartão 5',
      currency: 'EUR',
      closingDay: 25,
      dueDay: 5,
    });

    // Create a card statement
    const statement = await prisma.cardStatement.create({
      data: {
        id: newId(),
        cardId,
        openingDate: new Date('2026-10-01'),
        closingDate: new Date('2026-10-25'),
        cycle: '2026-10',
      },
    });

    // Add a charge to the statement
    await prisma.transaction.create({
      data: {
        id: newId(),
        householdId: H.householdId,
        kind: 'EXPENSE',
        cardStatementId: statement.id,
        categoryId: H.expenseCategoryId,
        date: new Date('2026-10-05'),
        description: 'Store purchase',
        currency: 'EUR',
        postings: [
          {
            accountId: account.id,
            amount: '-100',
          },
        ],
      },
    });

    // Import a payment with custom description
    const csvContent = 'date,description,amount\n2026-11-05,PAGAMENTO REF 998877,100.00\n';
    const batch = await imports.createBatch(H.householdId, {
      accountId: account.id,
      filename: 'payment.csv',
      content: csvContent,
      mapping: { date: 'date', description: 'description', amount: 'amount' },
    });

    // Confirm the payment import
    const paymentRecord = batch.records[0];
    expect(paymentRecord.description).toBe('PAGAMENTO REF 998877');

    const result = await imports.confirm(H.householdId, batch.batchId, [
      {
        recordId: paymentRecord!.id,
        paymentFromAccountId: account.id,
        statementId: statement.id,
      },
    ]);

    expect(result.imported).toBe(1);

    // Verify the payment was created with the imported description, not hardcoded
    const payment = await prisma.transaction.findFirst({
      where: {
        householdId: H.householdId,
        kind: 'CARD_PAYMENT',
        importedRecord: { batchId: batch.batchId },
      },
    });

    expect(payment).not.toBeNull();
    // Should use imported description "PAGAMENTO REF 998877", not "Pagamento de fatura — Cartão 5"
    expect(payment!.description).toBe('PAGAMENTO REF 998877');
  });
});
