import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { countLine } from './import-ledger-guards';

const HOUSEHOLD_A = '00000000-0000-4000-8000-00000000000a';
const HOUSEHOLD_B = '00000000-0000-4000-8000-00000000000b';
const BATCH_B = '00000000-0000-4000-8000-0000000000b1';
const RECORD = '00000000-0000-4000-8000-0000000000c1';

// A batch lookup that behaves like the database: the batch is found only under its own household.
function txWith(batchHousehold: string) {
  const updateMany = vi.fn(({ where }: { where: { id: string; householdId: string } }) =>
    Promise.resolve({ count: where.id === BATCH_B && where.householdId === batchHousehold ? 1 : 0 }),
  );
  const auditCreate = vi.fn(() => Promise.resolve({}));
  const tx = { importBatch: { updateMany, update: vi.fn() }, auditEvent: { create: auditCreate } };
  return { tx: tx as unknown as Prisma.TransactionClient, updateMany, auditCreate, raw: tx };
}

describe('countLine household isolation (senior review 02 L1-02)', () => {
  it('refuses a batch that belongs to another household and writes nothing', async () => {
    const { tx, updateMany, auditCreate } = txWith(HOUSEHOLD_B);
    await expect(countLine(tx, HOUSEHOLD_A, BATCH_B, RECORD, 'u1')).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_NOT_FOUND' },
    });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: BATCH_B, householdId: HOUSEHOLD_A }, data: expect.anything() });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('counts the line in the batch of its own household and audits it there', async () => {
    const { tx, auditCreate } = txWith(HOUSEHOLD_B);
    await countLine(tx, HOUSEHOLD_B, BATCH_B, RECORD, 'u1');
    expect(auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ householdId: HOUSEHOLD_B, entityId: BATCH_B }) });
  });
});
