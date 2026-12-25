import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';

const { prisma, accounts, transactions } = connect();
const providers = new ProvidersService(prisma);
const viewer = { role: 'OWNER', personId: null } as const;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const account = (householdId: string, label: string) =>
  accounts.create(householdId, {
    name: `Conta ${label} ${newId().slice(-6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000',
    openingBalanceDate: day('2026-01-01'),
  });
const balanceOf = async (householdId: string, accountId: string) => {
  const rows = await accounts.listWithBalances(householdId, viewer);
  return rows.find((a) => a.id === accountId)!.currentBalance;
};

describe('transaction correction', () => {
  it('cancels the wrong movement and posts the corrected one, with the balance following the correction', async () => {
    const H = await makeHousehold(prisma, 'CORR-OK');
    const acc = await account(H.householdId, 'ok');
    const original = await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      categoryId: H.expenseCategoryId,
      amount: '40.00',
      currency: 'EUR',
      date: day('2026-11-10'),
      description: 'Supermercado',
    });
    expect(await balanceOf(H.householdId, acc.id)).toBe('960.000000');

    const result = await transactions.correct(
      H.householdId,
      original.id,
      {
        accountId: acc.id,
        categoryId: H.expenseCategoryId,
        amount: '25.00',
        currency: 'EUR',
        date: day('2026-11-10'),
        description: 'Supermercado (corrigido)',
        reason: 'Valor errado no talão',
      },
      newId(),
    );

    expect(result.cancelledId).toBe(original.id);
    expect(result.id).not.toBe(original.id);
    expect(await balanceOf(H.householdId, acc.id)).toBe('975.000000');
    const old = await prisma.transaction.findUniqueOrThrow({ where: { id: original.id } });
    expect(old.status).toBe('CANCELLED');
    const replacement = await prisma.transaction.findUniqueOrThrow({ where: { id: result.id } });
    expect(replacement.status).not.toBe('CANCELLED');
    expect(replacement.description).toBe('Supermercado (corrigido)');
  });

  it('links the cancellation and the correction in the audit trail, without writing values there', async () => {
    const H = await makeHousehold(prisma, 'CORR-AUDIT');
    const acc = await account(H.householdId, 'audit');
    const original = await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      categoryId: H.expenseCategoryId,
      amount: '12.00',
      currency: 'EUR',
      date: day('2026-11-11'),
      description: 'Café',
    });
    const result = await transactions.correct(
      H.householdId,
      original.id,
      {
        accountId: acc.id,
        categoryId: H.expenseCategoryId,
        amount: '13.50',
        currency: 'EUR',
        date: day('2026-11-11'),
        description: 'Café com leite',
        reason: 'Faltava o leite',
      },
      newId(),
    );

    const linked = await prisma.auditEvent.findMany({ where: { householdId: H.householdId, correlationId: result.correlationId } });
    expect(linked.map((e) => e.action).sort()).toEqual(['transaction.cancelled', 'transaction.corrected']);
    const corrected = linked.find((e) => e.action === 'transaction.corrected')!;
    expect(corrected.entityId).toBe(result.id);
    expect(corrected.reason).toBe('Faltava o leite');
    expect(corrected.changedFields).toEqual(expect.arrayContaining(['amount', 'description']));
    expect(JSON.stringify(corrected.changedFields)).not.toContain('13.50');
    const cancelled = linked.find((e) => e.action === 'transaction.cancelled')!;
    expect(cancelled.entityId).toBe(original.id);
  });

  it('refuses to correct a movement that is already cancelled, and creates nothing', async () => {
    const H = await makeHousehold(prisma, 'CORR-TWICE');
    const acc = await account(H.householdId, 'twice');
    const original = await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      categoryId: H.expenseCategoryId,
      amount: '5.00',
      currency: 'EUR',
      date: day('2026-11-12'),
      description: 'Pão',
    });
    await transactions.cancel(H.householdId, original.id, 'Lançado por engano');
    const before = await prisma.transaction.count({ where: { householdId: H.householdId } });

    await expect(
      transactions.correct(H.householdId, original.id, {
        accountId: acc.id,
        categoryId: H.expenseCategoryId,
        amount: '6.00',
        currency: 'EUR',
        date: day('2026-11-12'),
        description: 'Pão',
        reason: 'Tentativa repetida',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.transaction.count({ where: { householdId: H.householdId } })).toBe(before);
    expect(await balanceOf(H.householdId, acc.id)).toBe('1000.000000');
  });

  it('keeps the original active when the corrected movement cannot be posted', async () => {
    const H = await makeHousehold(prisma, 'CORR-ROLLBACK');
    const acc = await account(H.householdId, 'rollback');
    const original = await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      categoryId: H.expenseCategoryId,
      amount: '30.00',
      currency: 'EUR',
      date: day('2026-11-13'),
      description: 'Jantar',
    });

    // An income category cannot carry an expense: the replacement is refused after the cancellation ran.
    await expect(
      transactions.correct(H.householdId, original.id, {
        accountId: acc.id,
        categoryId: H.incomeCategoryId,
        amount: '30.00',
        currency: 'EUR',
        date: day('2026-11-13'),
        description: 'Jantar',
        reason: 'Categoria errada',
      }),
    ).rejects.toBeDefined();

    const still = await prisma.transaction.findUniqueOrThrow({ where: { id: original.id } });
    expect(still.status).not.toBe('CANCELLED');
    expect(await balanceOf(H.householdId, acc.id)).toBe('970.000000');
    expect(await prisma.auditEvent.count({ where: { householdId: H.householdId, action: 'transaction.cancelled' } })).toBe(0);
  });

  it('never reaches another household: not found, and its balances stay the same', async () => {
    const H = await makeHousehold(prisma, 'CORR-OWNER');
    const Other = await makeHousehold(prisma, 'CORR-INTRUDER');
    const acc = await account(H.householdId, 'owner');
    const otherAcc = await account(Other.householdId, 'intruder');
    const original = await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      categoryId: H.expenseCategoryId,
      amount: '8.00',
      currency: 'EUR',
      date: day('2026-11-14'),
      description: 'Revista',
    });

    await expect(
      transactions.correct(Other.householdId, original.id, {
        accountId: otherAcc.id,
        categoryId: Other.expenseCategoryId,
        amount: '1.00',
        currency: 'EUR',
        date: day('2026-11-14'),
        description: 'Intrusão',
        reason: 'Tentativa de outro household',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: original.id } })).status).not.toBe('CANCELLED');
    expect(await balanceOf(H.householdId, acc.id)).toBe('992.000000');
    expect(await balanceOf(Other.householdId, otherAcc.id)).toBe('1000.000000');
  });
  it('refuses to correct an expense that settles a bill, so the bill is never silently unpaid (FIN-01)', async () => {
    const H = await makeHousehold(prisma, 'CORR-BILL');
    const acc = await account(H.householdId, 'bill');
    const provider = await providers.create(H.householdId, { name: 'Fornecedor CORR-BILL', serviceType: 'water' });
    const billId = newId();
    await prisma.bill.create({
      data: {
        id: billId,
        householdId: H.householdId,
        providerId: provider.id,
        periodStart: day('2026-09-01'),
        periodEnd: day('2026-09-30'),
        issueDate: day('2026-10-02'),
        dueDate: day('2026-10-15'),
        totalAmount: '30.00',
        currency: 'EUR',
      },
    });
    const original = await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      categoryId: H.expenseCategoryId,
      amount: '30.00',
      currency: 'EUR',
      date: day('2026-11-13'),
      description: 'Água',
    });
    await prisma.billPayment.create({
      data: { id: newId(), householdId: H.householdId, billId, transactionId: original.id, amount: '30.00' },
    });

    await expect(
      transactions.correct(H.householdId, original.id, {
        accountId: acc.id,
        categoryId: H.expenseCategoryId,
        amount: '30.00',
        currency: 'EUR',
        date: day('2026-11-13'),
        description: 'Água (corrigida)',
        reason: 'Descrição',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const still = await prisma.transaction.findUniqueOrThrow({ where: { id: original.id } });
    expect(still.status).not.toBe('CANCELLED');
    expect(await prisma.billPayment.count({ where: { billId } })).toBe(1);
  });
});
