/**
 * Financial audit FIN-002: an installment purchase sent twice with the same idempotency key
 * records one plan. Synthetic data only; disposable `_it` database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';

const { prisma, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const card = (await cards.create(H.householdId, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const body = {
    cardId: card,
    categoryId: H.expenseCategoryId,
    totalAmount: '1200',
    installmentCount: 12,
    currency: 'EUR',
    purchaseDate: day('2026-11-04'),
    description: 'Compra repetida',
    idempotencyKey: 'form-key-0001',
  };
  return { h: H.householdId, card, body };
}

const counts = async (householdId: string) => ({
  plans: await prisma.installmentPlan.count({ where: { householdId } }),
  movements: await prisma.transaction.count({ where: { householdId } }),
});

describe('installment purchase idempotency (FIN-002)', () => {
  it('the same key three times in sequence records one plan and returns it each time', async () => {
    const { h, body } = await setup('INST-SEQ');

    const first = await transactions.createInstallmentPurchase(h, body);
    const second = await transactions.createInstallmentPurchase(h, body);
    const third = await transactions.createInstallmentPurchase(h, body);

    expect(second.planId).toBe(first.planId);
    expect(third.planId).toBe(first.planId);
    expect(second.installments).toBe(12);
    expect(await counts(h)).toEqual({ plans: 1, movements: 12 });
  }, 60_000);

  it('the same key in parallel records one plan', async () => {
    const { h, body } = await setup('INST-PAR');

    const results = await Promise.all([
      transactions.createInstallmentPurchase(h, body),
      transactions.createInstallmentPurchase(h, body),
      transactions.createInstallmentPurchase(h, body),
    ]);

    expect(new Set(results.map((r) => r.planId)).size).toBe(1);
    expect(await counts(h)).toEqual({ plans: 1, movements: 12 });
  }, 60_000);

  it('the same key with another total, count, date, card or description is refused with 409 and records nothing more', async () => {
    const { h, body } = await setup('INST-DIFF');
    const otherCard = (await cards.create(h, { name: 'Outro', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    await transactions.createInstallmentPurchase(h, body);

    const variants = [
      { totalAmount: '1300' },
      { installmentCount: 6 },
      { purchaseDate: day('2026-11-05') },
      { cardId: otherCard },
      { description: 'Outra compra' },
      { financedAmount: '1260' },
    ];
    for (const variant of variants) {
      await expect(transactions.createInstallmentPurchase(h, { ...body, ...variant })).rejects.toBeInstanceOf(ConflictException);
    }
    expect(await counts(h)).toEqual({ plans: 1, movements: 12 });
  }, 60_000);

  it('the same key in another household does not collide, and neither household sees the other plan', async () => {
    const a = await setup('INST-HA');
    const b = await setup('INST-HB');

    const planA = await transactions.createInstallmentPurchase(a.h, a.body);
    const planB = await transactions.createInstallmentPurchase(b.h, b.body);

    expect(planB.planId).not.toBe(planA.planId);
    expect(await counts(a.h)).toEqual({ plans: 1, movements: 12 });
    expect(await counts(b.h)).toEqual({ plans: 1, movements: 12 });
  }, 60_000);

  it('without a key each request still records its own plan', async () => {
    const { h, body } = await setup('INST-NOKEY');
    const { idempotencyKey: _key, ...withoutKey } = body;

    await transactions.createInstallmentPurchase(h, withoutKey);
    await transactions.createInstallmentPurchase(h, withoutKey);

    expect(await counts(h)).toEqual({ plans: 2, movements: 24 });
  }, 60_000);
});
