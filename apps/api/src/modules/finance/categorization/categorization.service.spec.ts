import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CategorizationService } from './categorization.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H_A = '00000000-0000-4000-8000-00000000000a';
const CAT = '00000000-0000-4000-8000-0000000000c1';

function build(categoryHousehold: string) {
  const ruleCreate = vi.fn((a: { data: { id: string } }) => Promise.resolve({ id: a.data.id }));
  const tx = {
    categorizationRule: { create: ruleCreate, update: vi.fn(), delete: vi.fn(), findFirst: vi.fn(() => Promise.resolve(null)) },
    auditEvent: { create: vi.fn() },
    $executeRaw: vi.fn(),
  };
  const ruleFind = vi.fn(({ where }: { where: { id: string; householdId: string } }) =>
    Promise.resolve(where.householdId === H_A ? { id: where.id, matchType: 'CONTAINS', pattern: 'abc' } : null),
  );
  const prisma = {
    category: {
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(where.householdId === categoryHousehold ? { id: CAT } : null),
      ),
    },
    categorizationRule: { findFirst: ruleFind },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { service: new CategorizationService(prisma as unknown as PrismaService), tx, ruleFind };
}

describe('CategorizationService', () => {
  it('creates a rule and audits it', async () => {
    const { service, tx } = build(H_A);
    await service.create(H_A, { pattern: 'continente', categoryId: CAT });
    expect(tx.categorizationRule.create).toHaveBeenCalledOnce();
    expect(tx.auditEvent.create).toHaveBeenCalledOnce();
  });

  it('refuses a category from another household', async () => {
    const { service, tx } = build('another-household');
    await expect(service.create(H_A, { pattern: 'continente', categoryId: CAT })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.categorizationRule.create).not.toHaveBeenCalled();
  });

  it('refuses short patterns and unknown match types', async () => {
    const { service } = build(H_A);
    await expect(service.create(H_A, { pattern: 'ab', categoryId: CAT })).rejects.toThrow();
    await expect(service.create(H_A, { pattern: 'abcd', matchType: 'REGEX', categoryId: CAT })).rejects.toThrow();
  });

  it('never updates or deletes a rule of another household', async () => {
    const { service, tx, ruleFind } = build(H_A);
    const other = '00000000-0000-4000-8000-00000000000b';
    await expect(service.update(other, 'r1', { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(other, 'r1')).rejects.toBeInstanceOf(NotFoundException);
    expect(ruleFind.mock.calls[0]![0].where.householdId).toBe(other);
    expect(tx.categorizationRule.update).not.toHaveBeenCalled();
    expect(tx.categorizationRule.delete).not.toHaveBeenCalled();
  });
});

describe('CategorizationService identical rules', () => {
  const input = { pattern: ' Continente ', categoryId: CAT };

  function withExisting(existing: { id: string } | null) {
    const built = build(H_A);
    const find = vi.fn(() => Promise.resolve(existing));
    Object.assign(built.tx.categorizationRule, { findFirst: find });
    Object.assign(built.tx, { $executeRaw: vi.fn() });
    return { ...built, find };
  }

  it('refuses a second rule with the same condition and category', async () => {
    const { service, tx, find } = withExisting({ id: 'r1' });
    await expect(service.create(H_A, input)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.categorizationRule.create).not.toHaveBeenCalled();
    expect(find).toHaveBeenCalledWith({
      where: { householdId: H_A, categoryId: CAT, matchType: 'CONTAINS', pattern: { equals: 'Continente', mode: 'insensitive' } },
      select: { id: true },
    });
  });

  it('creates it when there is none, after locking the household rules', async () => {
    const { service, tx } = withExisting(null);
    await service.create(H_A, input);
    expect((tx as unknown as { $executeRaw: ReturnType<typeof vi.fn> }).$executeRaw).toHaveBeenCalledOnce();
    expect(tx.categorizationRule.create).toHaveBeenCalledOnce();
  });
});
