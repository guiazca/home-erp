import { describe, expect, it, vi } from 'vitest';
import { BudgetsService } from './budgets.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H_A = '00000000-0000-4000-8000-00000000000a';
const B1 = '00000000-0000-4000-8000-0000000000b1';
const B2 = '00000000-0000-4000-8000-0000000000b2';
const B3 = '00000000-0000-4000-8000-0000000000b3';
const H_B = '00000000-0000-4000-8000-00000000000b';
const FOREIGN = '00000000-0000-4000-8000-0000000000f0';

const row = (id: string) => ({
  id,
  name: 'Orçamento ficticio',
  periodStart: new Date('2026-12-01T00:00:00Z'),
  periodEnd: new Date('2026-12-31T00:00:00Z'),
});

/**
 * `ownedCursor` exists only in household A. Like the database, the lookup
 * returns it when the id matches and no household filter is applied, so a
 * dropped `householdId` in the service lets a foreign cursor through.
 */
function build(rows: ReturnType<typeof row>[], ownedCursor: string | null = null) {
  const findMany = vi.fn((_args: unknown) => Promise.resolve(rows));
  const findFirst = vi.fn(({ where }: { where: { id: string; householdId?: string } }) =>
    Promise.resolve(where.id === ownedCursor && (where.householdId === undefined || where.householdId === H_A) ? { id: where.id } : null),
  );
  const prisma = { budget: { findMany, findFirst } };
  return { service: new BudgetsService(prisma as unknown as PrismaService), findMany, findFirst };
}

describe('BudgetsService.listPeriods (paginação por cursor, #173)', () => {
  it('devolve uma página, o cursor seguinte e ordena até ao id', async () => {
    const { service, findMany } = build([row(B1), row(B2), row(B3)]);

    const page = await service.listPeriods(H_A, { limit: 2 });

    expect(page.items.map((b) => b.id)).toEqual([B1, B2]);
    expect(page.nextCursor).toBe(B2);
    const args = findMany.mock.calls[0]![0] as { where: unknown; take: number; orderBy: unknown[] };
    expect(args.where).toEqual({ householdId: H_A });
    expect(args.take).toBe(3);
    expect(args.orderBy).toEqual([{ periodStart: 'desc' }, { id: 'desc' }]);
  });

  it('não tem cursor seguinte na última página', async () => {
    const { service } = build([row(B1)]);
    const page = await service.listPeriods(H_A, { limit: 2 });
    expect(page).toEqual({ items: [expect.objectContaining({ id: B1 })], nextCursor: null });
  });

  it('continua a partir de um cursor do próprio household', async () => {
    const { service, findMany } = build([row(B3)], B2);
    await service.listPeriods(H_A, { limit: 2, cursor: B2 });
    const args = findMany.mock.calls[0]![0] as { cursor?: { id: string }; skip?: number };
    expect(args.cursor).toEqual({ id: B2 });
    expect(args.skip).toBe(1);
  });

  it('um cursor de outro household devolve página vazia e não lê nada (isolamento)', async () => {
    // B2 exists, but only in household A; household B asks with it.
    const { service, findMany, findFirst } = build([row(B1)], B2);
    const page = await service.listPeriods(H_B, { limit: 2, cursor: B2 });
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: B2, householdId: H_B } }));
    expect(findMany).not.toHaveBeenCalled();
  });

  it('um cursor inexistente devolve página vazia e não lê nada', async () => {
    const { service, findMany } = build([row(B1)], B2);
    const page = await service.listPeriods(H_A, { limit: 2, cursor: FOREIGN });
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(findMany).not.toHaveBeenCalled();
  });
});
