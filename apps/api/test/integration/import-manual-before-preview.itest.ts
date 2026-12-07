/**
 * Issue #166 (BE-1 of #120). A manual movement created before a new preview of
 * the same file: same value, within ±3 days. The preview may only flag it; the
 * confirmation must refuse the line unless the person declares it is a separate
 * movement. Synthetic data only, against a disposable `_it` PostgreSQL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/imports/imports.service';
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
  return { ...H, bank };
}

const expenses = (householdId: string, accountId: string) =>
  prisma.transaction.count({
    where: { householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' }, postings: { some: { accountId } } },
  });

describe('manual movement before a new preview (#166, BE-1 of #120)', () => {
  it('refuses to import a line that repeats a manual movement made before the preview, without declaration', async () => {
    const W = await world('DUP-MANUAL-BEFORE');

    // Manual movement, created first.
    await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '2.50',
      currency: 'EUR',
      date: day('2026-11-03'),
      description: 'Cafe sintetico',
    });
    expect(await expenses(W.householdId, W.bank)).toBe(1);

    // New preview of a file whose line has the same value, 1 day away.
    const preview = await imports.createBatch(W.householdId, {
      accountId: W.bank,
      filename: 'synthetic.csv',
      content: 'date,description,amount\n2026-11-04,Cafe sintetico,-2.50\n',
      mapping: MAPPING as unknown as Parameters<ImportsService['createBatch']>[1]['mapping'],
    });

    // Confirmation without a separate-movement declaration must not import it.
    const body = preview.records.map((r) => ({ recordId: r.id, categoryId: W.expenseCategoryId }));
    await expect(imports.confirm(W.householdId, preview.batchId, body)).rejects.toThrow();

    // Nothing was written: still only the manual movement.
    expect(await expenses(W.householdId, W.bank)).toBe(1);
  });
});
