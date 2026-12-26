/**
 * #157: a confirmação em segundo plano contra PostgreSQL real.
 *
 * - Uma importação interrompida a meio não duplica movimentos quando é confirmada de novo.
 * - Duas confirmações ao mesmo tempo nunca criam movimentos a dobrar.
 * - O estado de uma importação não é visível para outro household.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(),
  get: () => Promise.resolve(Buffer.from('')),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);
const OWNER = { role: 'OWNER', personId: null };
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const csv = (...lines: string[]) => `date,description,amount\n${lines.join('\n')}\n`;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const accountId = (
    await accounts.create(H.householdId, {
      name: `Conta ${label.slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const lines = Array.from({ length: 6 }, (_, i) => `2026-11-${String(10 + i).padStart(2, '0')},Compra ${i + 1},-${10 + i}.00`);
  const batch = await imports.createBatch(H.householdId, {
    accountId,
    filename: 'synthetic.csv',
    content: csv(...lines),
    mapping: MAPPING,
  });
  const selections = batch.records.map((r) => ({ recordId: r.id, categoryId: H.expenseCategoryId }));
  const movements = () => prisma.transaction.count({ where: { householdId: H.householdId, status: { not: 'CANCELLED' } } });
  const batchRow = () => prisma.importBatch.findUniqueOrThrow({ where: { id: batch.batchId } });
  return { ...H, batchId: batch.batchId, selections, movements, batchRow };
}

describe('background confirmation (#157)', () => {
  it('a run interrupted halfway does not duplicate movements when it is started again', async () => {
    const W = await world('IMP-157-RESUME');

    // What a run killed at line 3 leaves behind: lines 1 to 3 booked, the batch not closed.
    await expect(
      imports.confirm(W.householdId, W.batchId, W.selections, undefined, async (processed) => {
        if (processed === 3) throw new Error('simulated crash');
      }),
    ).rejects.toThrow('simulated crash');
    expect(await W.movements()).toBe(3);

    // The process restarts: the run that was marked as running is now interrupted.
    await prisma.importBatch.update({ where: { id: W.batchId }, data: { confirmationState: 'RUNNING' } });
    await imports.onModuleInit();
    expect((await W.batchRow()).confirmationState).toBe('FAILED');
    expect((await W.batchRow()).confirmationError).toBe('IMPORT_CONFIRMATION_INTERRUPTED');

    // Confirming again: the first three are skipped, the other three are booked.
    const { run } = await imports.startConfirm(W.householdId, W.batchId, W.selections);
    const result = await run;
    expect(result.imported).toBe(3);
    expect(result.skippedLines).toHaveLength(3);
    expect(await W.movements()).toBe(6);
    const row = await W.batchRow();
    expect(row.confirmationState).toBe('DONE');
    expect(row.status).toBe('CONFIRMED');
    expect(await imports.getConfirmation(W.householdId, W.batchId, OWNER)).toMatchObject({ state: 'DONE', total: 6, done: 6 });
  });

  it('two confirmations at the same time never book a line twice', async () => {
    const W = await world('IMP-157-CONCURRENT');
    const outcomes = await Promise.allSettled([
      imports.startConfirm(W.householdId, W.batchId, W.selections).then((s) => s.run),
      imports.startConfirm(W.householdId, W.batchId, W.selections).then((s) => s.run),
    ]);
    // Whichever run came first, nothing is booked twice; a refused start is only a conflict.
    const refused = outcomes.filter((o) => o.status === 'rejected');
    expect(refused.length).toBeLessThanOrEqual(1);
    expect(await W.movements()).toBe(6);
    expect(await W.batchRow()).toMatchObject({ status: 'CONFIRMED', confirmationState: 'DONE' });
  });

  it('a batch of another household shows no confirmation and cannot be started', async () => {
    const A = await world('IMP-157-ISO-A');
    const B = await makeHousehold(prisma, 'IMP-157-ISO-B');
    await expect(imports.getConfirmation(B.householdId, A.batchId, OWNER)).rejects.toBeInstanceOf(NotFoundException);
    await expect(imports.startConfirm(B.householdId, A.batchId, A.selections)).rejects.toBeInstanceOf(NotFoundException);
    expect(await A.movements()).toBe(0);
  });
});

describe('a start that lost the race against a finished run (financial audit, FIN-015)', () => {
  it('is refused and leaves the confirmed batch as DONE', async () => {
    const W = await world('FIN-015');
    await (
      await imports.startConfirm(W.householdId, W.batchId, W.selections)
    ).run;

    // The second request read the status before the first run closed the batch.
    const stale = vi.spyOn(prisma.importBatch, 'findFirst').mockResolvedValueOnce({ status: 'PREVIEWED' } as never);
    await expect(imports.startConfirm(W.householdId, W.batchId, W.selections).then((s) => s.run)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    stale.mockRestore();

    expect(await W.batchRow()).toMatchObject({ status: 'CONFIRMED', confirmationState: 'DONE', confirmationError: null });
    expect(await W.movements()).toBe(6);
  });
});
