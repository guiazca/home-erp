/**
 * Financial audit FIN-006: the same content under another bank identifier books only when the
 * person declares it is another movement. Synthetic data only; disposable `_it` database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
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

const MAPPING = { date: 'date', description: 'description', amount: 'amount', externalId: 'id' };
const file = (id: string) => `date,description,amount,id\n2026-11-03,Mercado sintetico,-10.00,${id}\n`;

async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const account = await accounts.create(h, {
    name: `Banco ${newId().slice(-6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000',
    openingBalanceDate: new Date('2026-01-01T00:00:00.000Z'),
  });
  const load = (id: string) =>
    imports.createBatch(h, {
      accountId: account.id,
      filename: `${id}.csv`,
      content: file(id),
      mapping: MAPPING as unknown as Parameters<ImportsService['createBatch']>[1]['mapping'],
    });
  const confirm = (batch: Awaited<ReturnType<typeof load>>, separateMovement?: true) =>
    imports.confirm(
      h,
      batch.batchId,
      batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId, separateMovement })),
    );
  const booked = () => prisma.transaction.count({ where: { householdId: h, kind: 'EXPENSE', status: { not: 'CANCELLED' } } });
  await confirm(await load('OLD-1'));
  return { load, confirm, booked };
}

describe('the same movement under another bank identifier (FIN-006)', () => {
  it('the preview asks for a declaration', async () => {
    const s = await setup('OTHERID-PREVIEW');

    const again = await s.load('NEW-1');

    expect(again.records.map((r) => [r.verdict, r.declarationRequired])).toEqual([['PROBABLE', true]]);
  });

  it('confirming without the declaration books nothing', async () => {
    const s = await setup('OTHERID-NODECL');

    const result = await s.confirm(await s.load('NEW-1'));

    expect(result.imported).toBe(0);
    expect(await s.booked()).toBe(1);
  });

  it('confirming with the declaration books the second movement', async () => {
    const s = await setup('OTHERID-DECL');

    const result = await s.confirm(await s.load('NEW-1'), true);

    expect(result.imported).toBe(1);
    expect(await s.booked()).toBe(2);
  });
});
