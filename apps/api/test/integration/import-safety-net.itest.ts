/**
 * Safety net of the statement import (QA-001 TST-006) against a real PostgreSQL.
 * Synthetic data only. Each block fails when its rule is broken: mutations M21
 * (the preview ignores the bank identifier) and M24 (claiming an imported record
 * stops being atomic).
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

const MAPPING = { date: 'date', description: 'description', amount: 'amount', externalId: 'ref' };
const csv = (...lines: string[]) => `date,description,amount,ref\n${lines.join('\n')}\n`;

const newAccount = async (householdId: string) =>
  (
    await accounts.create(householdId, {
      name: `Conta ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '100.00',
    })
  ).id;

const load = (householdId: string, accountId: string, content: string) =>
  imports.createBatch(householdId, { accountId, filename: 'synthetic.csv', content, mapping: MAPPING });

describe('preview and the bank identifier', () => {
  // Date (more than the weak-signal window apart) and text differ, so only the
  // identifier can tell that the line is already there.
  const FIRST = csv('2026-11-02,Loja sintetica,-5.00,REF-SYN-1');
  const REWRITTEN = csv('2026-11-20,Texto reescrito pelo banco,-5.00,REF-SYN-1');

  it('marks a line EXACT by its bank identifier even when date and text changed', async () => {
    const H = await makeHousehold(prisma, 'NET-ID');
    const accountId = await newAccount(H.householdId);
    const first = await load(H.householdId, accountId, FIRST);
    await imports.confirm(H.householdId, first.batchId, [
      { recordId: first.records[0]!.id, categoryId: H.expenseCategoryId },
    ]);

    const again = await load(H.householdId, accountId, REWRITTEN);

    expect(again.records[0]).toMatchObject({ verdict: 'EXACT', duplicateOfId: first.records[0]!.id });
    expect(again.summary).toMatchObject({ exactDuplicates: 1, importable: 0 });
    // Reading the preview back gives the same verdict.
    const reread = await imports.getPreview(H.householdId, again.batchId, { role: 'OWNER', personId: null });
    expect(reread.records[0]).toMatchObject({ verdict: 'EXACT', duplicateOfId: first.records[0]!.id });
  });

  it('keeps the identifier inside its account', async () => {
    const H = await makeHousehold(prisma, 'NET-ID-SCOPE');
    const accountId = await newAccount(H.householdId);
    const first = await load(H.householdId, accountId, FIRST);
    await imports.confirm(H.householdId, first.batchId, [
      { recordId: first.records[0]!.id, categoryId: H.expenseCategoryId },
    ]);

    const elsewhere = await load(H.householdId, await newAccount(H.householdId), REWRITTEN);

    expect(elsewhere.records[0]).toMatchObject({ verdict: 'NEW', duplicateOfId: null });
  });
});

describe('claiming an imported record', () => {
  /** Backends of this database waiting for an advisory lock. */
  const advisoryWaiters = async (client: Pick<typeof prisma, '$queryRaw'>) => {
    const [row] = await client.$queryRaw<Array<{ waiting: number }>>`
      SELECT count(*)::int AS waiting FROM pg_locks
      WHERE locktype = 'advisory' AND NOT granted
        AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
    return row!.waiting;
  };

  /**
   * Runs the calls so that all of them have read the record as not imported
   * before any of them may claim it: the account lock of the confirmation is
   * held until every call is queued behind it. Without this the race only
   * shows up sometimes.
   */
  async function queuedOnTheAccountLock<T>(accountId: string, calls: Array<() => Promise<T>>) {
    let running: Promise<PromiseSettledResult<T>[]> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import:${accountId}`}))`;
        running = Promise.allSettled(calls.map((call) => call()));
        const deadline = Date.now() + 3_000;
        // Polls on the connection that holds the lock: CI has a pool of three.
        while ((await advisoryWaiters(tx)) < calls.length) {
          if (Date.now() > deadline) throw new Error('The confirmations did not queue on the account lock.');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      },
      { timeout: 10_000 },
    );
    return running!;
  }

  it('two simultaneous "separate movement" confirmations create one movement and neither fails', async () => {
    const H = await makeHousehold(prisma, 'NET-CLAIM');
    const accountId = await newAccount(H.householdId);
    const batch = await load(H.householdId, accountId, csv('2026-11-03,Linha sintetica,-7.00,'));
    const recordId = batch.records[0]!.id;
    // "Separate movement" passes the duplicate check, so only the claim is left
    // to stop the second confirmation.
    const confirm = () =>
      imports.confirm(H.householdId, batch.batchId, [
        { recordId, categoryId: H.expenseCategoryId, separateMovement: true },
      ]);

    const results = await queuedOnTheAccountLock(accountId, [confirm, confirm]);

    expect(results.map((r) => (r.status === 'rejected' ? String(r.reason) : 'fulfilled'))).toEqual([
      'fulfilled',
      'fulfilled',
    ]);
    const outcomes = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    expect(outcomes.map((o) => o.imported).sort()).toEqual([0, 1]);
    expect(outcomes.map((o) => o.skipped).sort()).toEqual([0, 1]);
    expect(outcomes.flatMap((o) => o.errors)).toEqual([]);
    expect(await prisma.transaction.count({ where: { householdId: H.householdId, importedRecordId: recordId } })).toBe(1);
    expect(await prisma.posting.count({ where: { accountId } })).toBe(1);
  });
});
