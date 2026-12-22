/**
 * PRF-003 (issue #156): a purchase in N installments recalculates the card's
 * statements once, after the last installment, and not once per installment.
 * Synthetic data only; disposable `_it` database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { connect, makeHousehold } from './helpers';

const { prisma, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('installment purchase recalculates the card once (PRF-003)', () => {
  it('36 installments: one recalculation of the card, and the statements add up to the financed amount', async () => {
    const H = await makeHousehold(prisma, 'RECALC');
    const h = H.householdId;
    const card = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;

    const spy = vi.spyOn(cards, 'recalculateCard');
    try {
      await transactions.createInstallmentPurchase(h, {
        cardId: card,
        categoryId: H.expenseCategoryId,
        totalAmount: '3600',
        installmentCount: 36,
        currency: 'EUR',
        purchaseDate: day('2026-11-04'),
        description: 'Recalc 36x',
      });
      // Read before restoring: mockRestore() clears the recorded calls.
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }

    const statements = await prisma.cardStatement.findMany({ where: { cardId: card } });
    expect(statements).toHaveLength(36);
    const total = statements.reduce((sum, s) => sum + Number(s.totalAmount), 0);
    expect(total.toFixed(2)).toBe('3600.00');
  }, 60_000);

  it('a timeout at the end of the plan rolls back the whole plan: no plan, no installment, no posting', async () => {
    const H = await makeHousehold(prisma, 'ROLLBACK');
    const h = H.householdId;
    const card = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;

    // The last step of the plan fails the way a transaction over its limit does (P2028).
    const spy = vi.spyOn(cards, 'recalculateCard').mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Transaction API error: Transaction already closed', {
        code: 'P2028',
        clientVersion: '6',
      }),
    );
    try {
      await expect(
        transactions.createInstallmentPurchase(h, {
          cardId: card,
          categoryId: H.expenseCategoryId,
          totalAmount: '1200',
          installmentCount: 12,
          currency: 'EUR',
          purchaseDate: day('2026-11-04'),
          description: 'Rollback 12x',
        }),
      ).rejects.toMatchObject({ code: 'P2028' });
    } finally {
      spy.mockRestore();
    }

    expect(await prisma.installmentPlan.count({ where: { householdId: h } })).toBe(0);
    expect(await prisma.installment.count({ where: { plan: { householdId: h } } })).toBe(0);
    expect(await prisma.transaction.count({ where: { householdId: h } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { householdId: h, action: 'installment_plan.created' } })).toBe(0);
  }, 60_000);
});
