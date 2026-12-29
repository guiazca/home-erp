/** Last read of each store against a real PostgreSQL. Public data, no household. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../helpers';
import { createPrismaSupplierCheckStore } from '../../../src/modules/game-deals/suppliers/supplier-check.prisma-store';

const { prisma } = connect();
const store = createPrismaSupplierCheckStore(prisma);
const FIRST = new Date('2026-12-29T08:00:00Z');
const SECOND = new Date('2026-12-29T14:00:00Z');
const clean = () => prisma.supplierCheck.deleteMany({ where: { supplier: 'synthetic' } });

describe('supplier checks (PostgreSQL)', () => {
  beforeEach(clean);
  afterAll(clean);

  it('keeps the last successful read when a later one fails, and clears the failure afterwards', async () => {
    expect(await store.find('synthetic')).toBeNull();

    await store.record('synthetic', FIRST, null);
    await store.record('synthetic', SECOND, 'network');
    expect(await store.find('synthetic')).toEqual({
      supplier: 'synthetic',
      lastAttemptAt: SECOND,
      lastSuccessAt: FIRST,
      lastFailure: 'network',
    });

    await store.record('synthetic', SECOND, null);
    expect(await store.find('synthetic')).toMatchObject({ lastSuccessAt: SECOND, lastFailure: null });
  });

  it('refuses an unknown failure', async () => {
    await expect(store.record('synthetic', FIRST, 'other' as never)).rejects.toThrow();
  });
});
