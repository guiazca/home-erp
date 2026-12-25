import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/**
 * Pausar, reativar e editar uma recorrência nunca pode deixar cobranças
 * esperadas duplicadas nem tocar no histórico (MATCHED / MISSING).
 */
function build(rule: Partial<Record<string, unknown>> = {}, opts: { duplicate?: boolean } = {}) {
  const base = {
    id: 'r1',
    householdId: 'h',
    name: 'Ginásio',
    frequency: 'MONTHLY',
    currency: 'EUR',
    accountId: null,
    categoryId: null,
    expectedAmount: new Prisma.Decimal('30'),
    dayOfMonth: 5,
    isActive: true,
    startDate: new Date('2026-10-01'),
    endDate: null,
    ...rule,
  };
  const household = { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) };
  const findRule = vi.fn((args: { where: { id?: unknown } }) =>
    Promise.resolve(args.where.id && typeof args.where.id === 'object' ? (opts.duplicate ? { id: 'other' } : null) : { ...base }),
  );
  const tx = {
    $executeRaw: vi.fn(() => Promise.resolve(1)),
    $queryRaw: vi.fn(() => Promise.resolve([])),
    household,
    recurringRule: {
      findFirst: findRule,
      update: vi.fn((a: { data: Record<string, unknown> }) => {
        Object.assign(base, a.data);
        return Promise.resolve({ ...base });
      }),
    },
    expectedCharge: {
      deleteMany: vi.fn((_a: { where: unknown }) => Promise.resolve({ count: 1 })),
      updateMany: vi.fn((_a: { where: unknown; data: unknown }) => Promise.resolve({ count: 1 })),
      findMany: vi.fn(() => Promise.resolve([] as Array<{ id: string; dueDate: Date }>)),
      createMany: vi.fn((_a: { data: unknown[] }) => Promise.resolve({ count: 1 })),
    },
    auditEvent: { create: vi.fn((_a: { data: { action: string } }) => Promise.resolve({})) },
  };
  const prisma = {
    household,
    recurringRule: { findFirst: findRule },
    category: { findFirst: vi.fn(() => Promise.resolve({ id: 'c' })) },
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ id: 'a' })) },
    expectedCharge: tx.expectedCharge,
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  return { service: new RecurringService(prisma as unknown as PrismaService), tx, prisma };
}

describe('RecurringService.update', () => {
  // D10 (28/11/2026): o que já venceu é um registo. Antes, este teste fixava o
  // apagamento de todas as esperadas, que era o defeito DOM-002.
  it('pausar apaga só as cobranças por vencer e não gera novas', async () => {
    // Fixed day, not a due date of the rule (day 5): nothing is owed today.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-10T12:00:00.000Z') });
    const { service, tx } = build();
    const r = await service.update('h', 'r1', { isActive: false });
    expect(r.isActive).toBe(false);
    expect(tx.expectedCharge.deleteMany.mock.calls).toEqual([
      [{ where: { ruleId: 'r1', status: 'EXPECTED', dueDate: { gt: expect.any(Date) } } }],
    ]);
    expect(tx.expectedCharge.createMany).not.toHaveBeenCalled();
    vi.useRealTimers();
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('recurring.paused');
  });

  it('reativar só apaga o que está por vencer e regenera', async () => {
    const { service, tx } = build({ isActive: false });
    await service.update('h', 'r1', { isActive: true });
    expect(tx.expectedCharge.deleteMany.mock.calls).toEqual([
      [{ where: { ruleId: 'r1', status: 'EXPECTED', dueDate: { gt: expect.any(Date) } } }],
    ]);
    const regenerated = tx.expectedCharge.createMany.mock.calls[0]![0].data as Array<{ ruleId: string }>;
    expect(regenerated.length).toBeGreaterThan(0);
    expect(regenerated.every((c) => c.ruleId === 'r1')).toBe(true);
    // As cobranças encontradas (MATCHED) ou em falta (MISSING) nunca são apagadas.
    expect(JSON.stringify(tx.expectedCharge.deleteMany.mock.calls)).not.toMatch(/MATCHED|MISSING/);
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('recurring.resumed');
  });

  it('mudar o dia do mês apaga só as futuras esperadas e regenera', async () => {
    const { service, tx } = build();
    // One charge far ahead, on the old day.
    tx.expectedCharge.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'c1', dueDate: new Date('2099-03-05') }]);
    await service.update('h', 'r1', { dayOfMonth: 20 });
    expect(tx.expectedCharge.findMany).toHaveBeenCalledWith({
      where: { ruleId: 'r1', status: 'EXPECTED', dueDate: { gt: expect.any(Date) } },
      select: { id: true, dueDate: true },
    });
    expect(tx.expectedCharge.deleteMany.mock.calls).toEqual([[{ where: { id: { in: ['c1'] }, status: 'EXPECTED' } }]]);
    // The regenerated charges belong to this rule, and are expected (not already paid or missing).
    const created = tx.expectedCharge.createMany.mock.calls[0]![0].data as Array<{ ruleId: string; status?: string }>;
    expect(created.length).toBeGreaterThan(0);
    expect(created.every((c) => c.ruleId === 'r1')).toBe(true);
  });

  it('mudar só o nome não toca nas cobranças', async () => {
    const { service, tx } = build();
    await service.update('h', 'r1', { name: 'Ginásio Novo' });
    expect(tx.expectedCharge.deleteMany).not.toHaveBeenCalled();
    expect(tx.recurringRule.update.mock.calls[0]![0].data.name).toBe('Ginásio Novo');
  });

  // FIN-107: o create recusa um nome só com espaços; o update gravava ''.
  it('recusa um nome só com espaços ao editar (FIN-107)', async () => {
    const { service, tx } = build();
    await expect(service.update('h', 'r1', { name: '   ' })).rejects.toMatchObject({
      response: { messageCode: 'RECURRING_NAME_REQUIRED' },
    });
    expect(tx.recurringRule.update).not.toHaveBeenCalled();
  });

  it('mudar o valor esperado muda as cobranças por vencer, sem apagar nenhuma', async () => {
    const { service, tx } = build();
    await service.update('h', 'r1', { expectedAmount: '35.00' });
    expect(tx.expectedCharge.updateMany).toHaveBeenCalledWith({
      where: { ruleId: 'r1', status: 'EXPECTED', dueDate: { gte: expect.any(Date) } },
      data: { expectedAmount: new Prisma.Decimal('35.00') },
    });
    expect(tx.expectedCharge.deleteMany).not.toHaveBeenCalled();
  });

  it('recusa uma recorrência igual a outra ativa (duplicada)', async () => {
    const { service, tx } = build({}, { duplicate: true });
    await expect(service.update('h', 'r1', { name: 'Outra' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.recurringRule.update).not.toHaveBeenCalled();
  });

  it('recorrência de outro household: 404 e nada alterado', async () => {
    const prisma = { recurringRule: { findFirst: vi.fn(() => Promise.resolve(null)) } };
    const service = new RecurringService(prisma as unknown as PrismaService);
    await expect(service.update('outro', 'r1', { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.recurringRule.findFirst).toHaveBeenCalledWith({ where: { id: 'r1', householdId: 'outro' } });
  });
});

describe('RecurringService.generateCharges', () => {
  it('uma recorrência pausada não gera cobranças', async () => {
    const { service, tx } = build({ isActive: false });
    expect(await service.generateCharges('h', 'r1', 6)).toBe(0);
    expect(tx.expectedCharge.createMany).not.toHaveBeenCalled();
  });
});
