import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CategoriesService } from './categories.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const PARENT = '00000000-0000-4000-8000-0000000000b1';

/** `parent` is what the parent lookup returns; `sameName` is an existing root with the requested name. */
function makeService(opts: { parent?: Record<string, unknown> | null; sameName?: boolean }) {
  const categoryCreate = vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({ id: 'new', ...data }));
  const tx = { category: { create: categoryCreate }, auditEvent: { create: vi.fn() } };
  const findFirst = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
    await Promise.resolve();
    if ('id' in where) return opts.parent ?? null;
    return opts.sameName ? { id: 'other' } : null;
  });
  const prisma = {
    category: { findFirst },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new CategoriesService(prisma as unknown as PrismaService), categoryCreate };
}

const goodParent = { id: PARENT, type: 'EXPENSE', parentId: null, isArchived: false };

describe('CategoriesService.create validation (FIN-18)', () => {
  it('refuses a child whose type differs from its parent', async () => {
    const { service, categoryCreate } = makeService({ parent: goodParent });
    await expect(service.create(H, { name: 'Salário extra', type: 'INCOME', parentId: PARENT })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(categoryCreate).not.toHaveBeenCalled();
  });

  it('refuses a third level: the tree shows two levels only', async () => {
    const { service, categoryCreate } = makeService({ parent: { ...goodParent, parentId: 'grandparent' } });
    await expect(service.create(H, { name: 'Neto', type: 'EXPENSE', parentId: PARENT })).rejects.toBeInstanceOf(BadRequestException);
    expect(categoryCreate).not.toHaveBeenCalled();
  });

  it('refuses an archived parent', async () => {
    const { service, categoryCreate } = makeService({ parent: { ...goodParent, isArchived: true } });
    await expect(service.create(H, { name: 'Filho', type: 'EXPENSE', parentId: PARENT })).rejects.toBeInstanceOf(BadRequestException);
    expect(categoryCreate).not.toHaveBeenCalled();
  });

  it('refuses a root whose name is already a root of the household', async () => {
    const { service, categoryCreate } = makeService({ sameName: true });
    await expect(service.create(H, { name: 'Alimentação', type: 'EXPENSE' })).rejects.toBeInstanceOf(ConflictException);
    expect(categoryCreate).not.toHaveBeenCalled();
  });

  it('still creates a valid child of an active parent of the same type', async () => {
    const { service, categoryCreate } = makeService({ parent: goodParent });
    await service.create(H, { name: 'Supermercado', type: 'EXPENSE', parentId: PARENT });
    expect(categoryCreate).toHaveBeenCalledOnce();
  });
});
