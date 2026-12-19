/**
 * PRF-003 (issue #156): simultaneous installment purchases on one card.
 * Before the batched writes, six purchases of 120 installments at once gave three
 * P2028 (transaction past Prisma's limit). Synthetic data only; disposable `_it` base.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { connect, makeHousehold } from './helpers';

const { prisma, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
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
    const times = await Promise.all([1, 2, 3, 4, 5, 6].map(one));
    appendFileSync('/private/tmp/claude-501/s/263891586751/scratchpad/conc-after.log', `CONC ms ${JSON.stringify(times)}\n`);

    const plans = await prisma.installmentPlan.findMany({ where: { householdId: H.householdId }, include: { installments: true } });
    expect(plans).toHaveLength(6);
    for (const plan of plans) {
      expect(plan.installments).toHaveLength(120);
      expect(plan.installments.reduce((s, i) => s + Number(i.amount), 0).toFixed(2)).toBe('1200.00');
    }
  }, 300_000);
});
