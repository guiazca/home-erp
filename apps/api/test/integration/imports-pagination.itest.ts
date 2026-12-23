/**
 * DE-12 (issue #173): paginação por cursor do histórico de importações e das
 * linhas de um lote. Synthetic data only, on a disposable `_it` database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(undefined),
  get: () => Promise.reject(new Error('no file')),
  delete: () => Promise.resolve(undefined),
  exists: () => Promise.resolve(false),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** Batches with the same creation instant: only the id tells them apart. */
async function batchesOf(householdId: string, count: number, createdAt = new Date('2026-11-20T10:00:00.000Z')) {
  const ids = Array.from({ length: count }, () => newId());
  await prisma.importBatch.createMany({
    data: ids.map((id) => ({ id, householdId, format: 'csv', adapter: 'generic-csv', status: 'CONFIRMED', createdAt })),
  });
  return ids;
}

async function walkBatches(householdId: string, limit?: number) {
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 500; page++) {
    const result = await imports.list(householdId, { role: 'OWNER', personId: null }, { limit, cursor });
    seen.push(...result.items.map((b) => b.id));
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return seen;
}

describe('the import history pages with a cursor (DE-12)', () => {
  it.each([50, 100, 200])('returns every batch once with a page of %i, newest first and id-tied', async (limit) => {
    const H = await makeHousehold(prisma, 'DE12-LIST');
    const ids = await batchesOf(H.householdId, 230);
    expect(await walkBatches(H.householdId, limit)).toEqual([...ids].sort().reverse());
  });

  it('orders by creation instant first, then by id', async () => {
    const H = await makeHousehold(prisma, 'DE12-ORDER');
    const older = await batchesOf(H.householdId, 3, new Date('2026-10-01T00:00:00.000Z'));
    const newer = await batchesOf(H.householdId, 3, new Date('2026-11-01T00:00:00.000Z'));
    expect(await walkBatches(H.householdId, 2)).toEqual([...[...newer].sort().reverse(), ...[...older].sort().reverse()]);
  });

  it('uses a page of 50 when no limit is given, and never more than 200', async () => {
    const H = await makeHousehold(prisma, 'DE12-SIZE');
    await batchesOf(H.householdId, 260);
    const byDefault = await imports.list(H.householdId, { role: 'OWNER', personId: null }, {});
    expect(byDefault.items).toHaveLength(50);
    expect(byDefault.nextCursor).not.toBeNull();
    const asked = await imports.list(H.householdId, { role: 'OWNER', personId: null }, { limit: 500 });
    expect(asked.items).toHaveLength(200);
  });

  it('gives no next page after the last batch', async () => {
    const H = await makeHousehold(prisma, 'DE12-END');
    await batchesOf(H.householdId, 2);
    expect(await imports.list(H.householdId, { role: 'OWNER', personId: null }, { limit: 2 })).toMatchObject({ nextCursor: null });
  });

  it('answers an unknown cursor with an empty page', async () => {
    const H = await makeHousehold(prisma, 'DE12-UNKNOWN');
    await batchesOf(H.householdId, 5);
    expect(await imports.list(H.householdId, { role: 'OWNER', personId: null }, { limit: 2, cursor: newId() })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('a cursor of another household reveals nothing, even with its rows around it', async () => {
    const mine = await makeHousehold(prisma, 'DE12-MINE');
    const theirs = await makeHousehold(prisma, 'DE12-THEIRS');
    await batchesOf(mine.householdId, 10);
    const foreignIds = await batchesOf(theirs.householdId, 10);

    const foreign = await imports.list(mine.householdId, { role: 'OWNER', personId: null }, { limit: 5, cursor: foreignIds[5] });
    const unknown = await imports.list(mine.householdId, { role: 'OWNER', personId: null }, { limit: 5, cursor: newId() });
    expect(foreign).toEqual({ items: [], nextCursor: null });
    expect(foreign).toEqual(unknown);
  });

  it('lists only the caller household', async () => {
    const mine = await makeHousehold(prisma, 'DE12-ONLY-MINE');
    const theirs = await makeHousehold(prisma, 'DE12-ONLY-THEIRS');
    const mineIds = await batchesOf(mine.householdId, 60);
    await batchesOf(theirs.householdId, 60);
    expect(await walkBatches(mine.householdId, 50)).toEqual([...mineIds].sort().reverse());
  });
});

/** A synthetic CSV with `count` lines, each with its own external id. */
const csvOf = (count: number) =>
  [
    'date;description;amount;currency;id',
    ...Array.from({ length: count }, (_, i) => `${String((i % 28) + 1).padStart(2, '0')}/10/2026;LINHA ${i};-1,00;EUR;ext-${i}`),
  ].join('\n');

async function batchWithLines(householdId: string, count: number) {
  const account = await accounts.create(householdId, {
    name: `Conta ${newId().slice(0, 8)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '0.00',
  });
  const batch = await imports.createBatch(householdId, {
    accountId: account.id,
    filename: 'synthetic.csv',
    content: csvOf(count),
    mapping: {
      date: 'date',
      description: 'description',
      amount: 'amount',
      currency: 'currency',
      externalId: 'id',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    },
  });
  return batch.batchId;
}

async function walkLines(householdId: string, batchId: string, limit?: number) {
  const seen: number[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 500; page++) {
    const result = await imports.getPreview(householdId, batchId, { role: 'OWNER', personId: null }, { limit, cursor });
    seen.push(...result.records.map((r) => r.lineNumber));
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return seen;
}

describe('the lines of an import batch page with a cursor (DE-12)', () => {
  it.each([50, 100, 200])('returns every line once with a page of %i, in file order', async (limit) => {
    const H = await makeHousehold(prisma, 'DE12-LINES');
    const batchId = await batchWithLines(H.householdId, 250);
    const expected = Array.from({ length: 250 }, (_, i) => i + 2);
    // A page holds `limit` lines and says whether another one follows.
    const first = await imports.getPreview(H.householdId, batchId, { role: 'OWNER', personId: null }, { limit });
    expect(first.records).toHaveLength(limit);
    expect(first.nextCursor).not.toBeNull();
    expect(await walkLines(H.householdId, batchId, limit)).toEqual(expected);
  });

  it('keeps the batch header on every page', async () => {
    const H = await makeHousehold(prisma, 'DE12-HEADER');
    const batchId = await batchWithLines(H.householdId, 120);
    const first = await imports.getPreview(H.householdId, batchId, { role: 'OWNER', personId: null }, { limit: 50 });
    const second = await imports.getPreview(
      H.householdId,
      batchId,
      { role: 'OWNER', personId: null },
      { limit: 50, cursor: first.nextCursor! },
    );
    expect(first.records).toHaveLength(50);
    expect(second.batchId).toBe(batchId);
    expect(second.account?.currency).toBe('EUR');
    expect(second.status).toBe(first.status);
  });

  it('answers a line cursor of another batch, or of another household, with an empty page', async () => {
    const mine = await makeHousehold(prisma, 'DE12-LINES-MINE');
    const theirs = await makeHousehold(prisma, 'DE12-LINES-THEIRS');
    const batchId = await batchWithLines(mine.householdId, 60);
    const otherBatch = await batchWithLines(mine.householdId, 60);
    const foreignBatch = await batchWithLines(theirs.householdId, 60);
    const foreignPage = await imports.getPreview(theirs.householdId, foreignBatch, { role: 'OWNER', personId: null }, { limit: 10 });

    const otherBatchCursor = (await imports.getPreview(mine.householdId, otherBatch, { role: 'OWNER', personId: null }, { limit: 10 }))
      .nextCursor!;
    const crossBatch = await imports.getPreview(
      mine.householdId,
      batchId,
      { role: 'OWNER', personId: null },
      { limit: 10, cursor: otherBatchCursor },
    );
    expect(crossBatch.records).toEqual([]);
    expect(crossBatch.nextCursor).toBeNull();

    const crossHousehold = await imports.getPreview(
      mine.householdId,
      batchId,
      { role: 'OWNER', personId: null },
      { limit: 10, cursor: foreignPage.nextCursor! },
    );
    expect(crossHousehold.records).toEqual([]);
  });

  it('an unknown line cursor gives an empty page, not an error', async () => {
    const H = await makeHousehold(prisma, 'DE12-LINES-UNKNOWN');
    const batchId = await batchWithLines(H.householdId, 10);
    const page = await imports.getPreview(H.householdId, batchId, { role: 'OWNER', personId: null }, { limit: 5, cursor: newId() });
    expect(page.records).toEqual([]);
    expect(page.nextCursor).toBeNull();
  });
});
