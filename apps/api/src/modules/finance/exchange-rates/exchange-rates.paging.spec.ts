import { describe, expect, it, vi } from 'vitest';
import { ExchangeRatesService } from './exchange-rates.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H_A = '00000000-0000-4000-8000-00000000000a';
const H_B = '00000000-0000-4000-8000-00000000000b';
const R1 = '00000000-0000-4000-8000-0000000000r1'.replace('r1', '01');
const R2 = '00000000-0000-4000-8000-0000000000r2'.replace('r2', '02');
const R3 = '00000000-0000-4000-8000-0000000000r3'.replace('r3', '03');
const FOREIGN = '00000000-0000-4000-8000-0000000000f0';

const row = (id: string) => ({
  id,
  fromCurrency: 'BRL',
  toCurrency: 'EUR',
  rate: { toString: () => '0.1650' },
  referenceDate: new Date('2026-12-01T00:00:00Z'),
  source: 'Fonte ficticia',
  note: null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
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
  const prisma = { reportingRate: { findMany, findFirst } };
  return { service: new ExchangeRatesService(prisma as unknown as PrismaService), findMany, findFirst };
}

describe('ExchangeRatesService.list (paginação por cursor)', () => {
  it('devolve uma página, o cursor seguinte e ordena até ao id', async () => {
    const { service, findMany } = build([row(R1), row(R2), row(R3)]);

    const page = await service.list(H_A, { limit: 2 });

    expect(page.items.map((r) => r.id)).toEqual([R1, R2]);
    expect(page.nextCursor).toBe(R2);
    const args = findMany.mock.calls[0]![0] as { where: unknown; take: number; orderBy: unknown[] };
    expect(args.where).toEqual({ householdId: H_A });
    expect(args.take).toBe(3);
    expect(args.orderBy).toEqual([{ referenceDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]);
  });

  it('não tem cursor seguinte na última página', async () => {
    const { service } = build([row(R1)]);
    const page = await service.list(H_A, { limit: 2 });
    expect(page).toEqual({ items: [expect.objectContaining({ id: R1 })], nextCursor: null });
  });

  it('continua a partir de um cursor do próprio household', async () => {
    const { service, findMany } = build([row(R3)], R2);
    await service.list(H_A, { limit: 2, cursor: R2 });
    const args = findMany.mock.calls[0]![0] as { cursor?: { id: string }; skip?: number };
    expect(args.cursor).toEqual({ id: R2 });
    expect(args.skip).toBe(1);
  });

  it('um cursor de outro household devolve página vazia e não lê nada (isolamento)', async () => {
    // R2 exists, but only in household A; household B asks with it.
    const { service, findMany, findFirst } = build([row(R1)], R2);
    const page = await service.list(H_B, { limit: 2, cursor: R2 });
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: R2, householdId: H_B } }));
    expect(findMany).not.toHaveBeenCalled();
  });

  it('um cursor inexistente devolve página vazia e não lê nada', async () => {
    const { service, findMany } = build([row(R1)], null);
    const page = await service.list(H_A, { limit: 2, cursor: FOREIGN });
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(findMany).not.toHaveBeenCalled();
  });
});
