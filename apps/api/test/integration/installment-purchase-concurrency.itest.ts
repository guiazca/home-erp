/**
 * PRF-003 (issue #156): simultaneous installment purchases on one card.
 * Before the batched writes, six purchases of 120 installments at once gave three
 * P2028 (transaction past Prisma's limit). Synthetic data only; disposable `_it` base.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold, sumAmounts, unbalancedMovements } from './helpers';

const { prisma, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
// Whatever the race, the books close: every movement to zero in each currency.
afterEach(async () => {
  expect(await unbalancedMovements(prisma)).toEqual([]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('simultaneous installment purchases on one card (PRF-003)', () => {
  it('six purchases of 120 installments at the same time all succeed, with no partial plan', async () => {
    const H = await makeHousehold(prisma, 'CONC');
    const card = (await cards.create(H.householdId, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;

    const one = async (i: number) => {
      const t0 = performance.now();
      await transactions.createInstallmentPurchase(H.householdId, {
        cardId: card,
        categoryId: H.expenseCategoryId,
        totalAmount: '1200',
        installmentCount: 120,
        currency: 'EUR',
        purchaseDate: day(`2026-11-0${i}`),
        description: `Concorrente ${i}`,
      });
      return Math.round(performance.now() - t0);
    };
    await Promise.all([1, 2, 3, 4, 5, 6].map(one));

    const plans = await prisma.installmentPlan.findMany({ where: { householdId: H.householdId }, include: { installments: true } });
    expect(plans).toHaveLength(6);
    for (const plan of plans) {
      expect(plan.installments).toHaveLength(120);
      expect(sumAmounts(plan.installments.map((i) => i.amount)).toFixed(2)).toBe('1200.00');
    }
  }, 300_000);
});
