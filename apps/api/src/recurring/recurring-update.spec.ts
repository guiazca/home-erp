import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Pausar, reativar e editar uma recorrência nunca pode deixar cobranças
 * esperadas duplicadas nem tocar no histórico (MATCHED / MISSING).
 */
function build(rule: Partial<Record<string, unknown>> = {}, opts: { duplicate?: boolean } = {}) {
  const base = {
    id: 'r1', householdId: 'h', name: 'Ginásio', frequency: 'MONTHLY', currency: 'EUR', accountId: null, categoryId: null,
    expectedAmount: new Prisma.Decimal('30'), dayOfMonth: 5, isActive: true, startDate: new Date('2026-10-01'), endDate: null, ...rule,
  };
  const tx = {
    recurringRule: {
      update: vi.fn((a: { data: Record<string, unknown> }) => {
        Object.assign(base, a.data);
        return Promise.resolve({});
      }),
    },
    expectedCharge: { deleteMany: vi.fn((_a: { where: { status: string; dueDate?: { gte: Date } } }) => Promise.resolve({ count: 1 })), findUnique: vi.fn(() => Promise.resolve(null)), findMany: vi.fn(() => Promise.resolve([])), createMany: vi.fn(() => Promise.resolve({ count: 1 })) },
    auditEvent: { create: vi.fn((_a: { data: { action: string } }) => Promise.resolve({})) },
  };
  const prisma = {
    household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
    recurringRule: {
      findFirst: vi.fn((args: { where: { id?: unknown } }) =>
        Promise.resolve(args.where.id && typeof args.where.id === 'object' ? (opts.duplicate ? { id: 'other' } : null) : base),
      ),
    },
    category: { findFirst: vi.fn(() => Promise.resolve({ id: 'c' })) },
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ id: 'a' })) },
    expectedCharge: tx.expectedCharge,
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  return { service: new RecurringService(prisma as unknown as PrismaService), tx, prisma };
}

describe('RecurringService.update', () => {
  it('pausar apaga as cobranças ainda esperadas e não gera novas', async () => {
    const { service, tx } = build();
    const r = await service.update('h', 'r1', { isActive: false });
    expect(r.isActive).toBe(false);
    expect(tx.expectedCharge.deleteMany).toHaveBeenCalledWith({ where: { ruleId: 'r1', status: 'EXPECTED' } });
    expect(tx.expectedCharge.createMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('recurring.paused');
  });

  it('reativar apaga as esperadas antigas (evita falsos «em falta») e regenera, sem duplicar', async () => {
    const { service, tx } = build({ isActive: false });
    await service.update('h', 'r1', { isActive: true });
    expect(tx.expectedCharge.deleteMany).toHaveBeenCalledWith({ where: { ruleId: 'r1', status: 'EXPECTED' } });
    expect(tx.expectedCharge.createMany).toHaveBeenCalled();
    // As cobranças encontradas (MATCHED) ou em falta (MISSING) nunca são apagadas.
    expect(JSON.stringify(tx.expectedCharge.deleteMany.mock.calls)).not.toMatch(/MATCHED|MISSING/);
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('recurring.resumed');
  });

  it('mudar o dia do mês apaga só as futuras esperadas e regenera', async () => {
    const { service, tx } = build();
    await service.update('h', 'r1', { dayOfMonth: 20 });
    const where = tx.expectedCharge.deleteMany.mock.calls[0]![0].where;
    expect(where.status).toBe('EXPECTED');
    expect(where.dueDate?.gte).toBeInstanceOf(Date);
    expect(tx.expectedCharge.createMany).toHaveBeenCalled();
  });

  it('mudar só o nome não toca nas cobranças', async () => {
    const { service, tx } = build();
    await service.update('h', 'r1', { name: 'Ginásio Novo' });
    expect(tx.expectedCharge.deleteMany).not.toHaveBeenCalled();
    expect(tx.recurringRule.update.mock.calls[0]![0].data.name).toBe('Ginásio Novo');
  });

  it('mudar o valor esperado regenera as futuras', async () => {
    const { service, tx } = build();
    await service.update('h', 'r1', { expectedAmount: '35.00' });
    expect(tx.expectedCharge.deleteMany).toHaveBeenCalled();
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
