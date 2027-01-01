import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

/** Financial audit FIN-027: voiding a whole installment purchase at once, over HTTP. Synthetic data. */
let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Plan A');
  b = await signUp(t, 'Plan B');
});
afterAll(async () => {
  await t?.close();
});

async function expenseCategory(s: Session) {
  return (await t.prisma.category.findFirstOrThrow({ where: { householdId: s.householdId, type: 'EXPENSE', parentId: { not: null } } })).id;
}

async function purchase(s: Session) {
  const card = await t
    .http()
    .post('/api/v1/finance/cards')
    .set('Cookie', s.cookie)
    .send({ name: `Cartão ${Math.random()}`, currency: 'EUR', closingDay: 1, dueDay: 10 })
    .expect(201);
  const res = await t
    .http()
    .post('/api/v1/finance/transactions/installment-purchase')
    .set('Cookie', s.cookie)
    .send({
      cardId: card.body.id,
      categoryId: await expenseCategory(s),
      totalAmount: '120.00',
      installmentCount: 12,
      currency: 'EUR',
      purchaseDate: '2026-03-05',
      description: 'Televisão fictícia',
      idempotencyKey: `plan-${Math.random().toString(36).slice(2, 12)}`,
    })
    .expect(201);
  return { planId: res.body.planId as string, cardId: card.body.id as string };
}

const rowsOf = (planId: string) =>
  t.prisma.transaction.findMany({ where: { installment: { planId } }, orderBy: { date: 'asc' }, include: { installment: true } });
const voidPlan = (s: Session, planId: string) =>
  t.http().delete(`/api/v1/finance/transactions/installment-plans/${planId}`).set('Cookie', s.cookie).send({ reason: 'engano' });
const owedOn = async (cardId: string) =>
  (await t.prisma.cardStatement.findMany({ where: { cardId } })).filter((s) => !s.totalAmount.isZero()).length;

describe('void a whole installment purchase', () => {
  it('cancels every installment, the plan and the statement totals, once', async () => {
    const { planId, cardId } = await purchase(a);
    const list = await t.http().get('/api/v1/finance/transactions?limit=50').set('Cookie', a.cookie).expect(200);
    expect(list.body.items[0].installment.planId).toBe(planId);

    const res = await voidPlan(a, planId).expect(200);
    expect(res.body).toEqual({ planId, cancelled: 12 });

    const rows = await rowsOf(planId);
    expect(rows.map((r) => r.status)).toEqual(Array(12).fill('CANCELLED'));
    expect(rows.map((r) => r.installment!.status)).toEqual(Array(12).fill('CANCELLED'));
    expect((await t.prisma.installmentPlan.findUniqueOrThrow({ where: { id: planId } })).isCancelled).toBe(true);
    expect(await owedOn(cardId)).toBe(0);
    expect(await t.prisma.auditEvent.count({ where: { entityId: planId, action: 'installment_plan.cancelled' } })).toBe(1);
    await voidPlan(a, planId).expect(400);
  });

  it('cancels what is left after one installment was cancelled alone', async () => {
    const { planId } = await purchase(a);
    const [first] = await rowsOf(planId);
    await t.http().delete(`/api/v1/finance/transactions/${first!.id}`).set('Cookie', a.cookie).send({ reason: 'só esta' }).expect(200);
    expect((await voidPlan(a, planId).expect(200)).body.cancelled).toBe(11);
  });

  it('refuses the whole purchase when one installment has a refund, and changes nothing', async () => {
    const { planId, cardId } = await purchase(a);
    const rows = await rowsOf(planId);
    await t
      .http()
      .post('/api/v1/finance/transactions/card-refund')
      .set('Cookie', a.cookie)
      .send({
        cardId,
        categoryId: (
          await t.prisma.category.findFirstOrThrow({ where: { householdId: a.householdId, type: 'INCOME', parentId: { not: null } } })
        ).id,
        idempotencyKey: `refund-${planId}`,
        amount: '2.00',
        date: '2026-03-20',
        description: 'Estorno',
        purchaseTransactionId: rows[2]!.id,
      })
      .expect(201);
    const res = await voidPlan(a, planId).expect(400);
    // The client renders the text from the code (ADR-0064): the API sends the code and its values only.
    expect(res.body.messageCode).toBe('TRANSACTION_INSTALMENT_PLAN_REFUNDED');
    expect(res.body.messageParams).toHaveProperty('sequence');
    expect((await rowsOf(planId)).filter((r) => r.status === 'CANCELLED')).toHaveLength(0);
  });

  it('is invisible to another household, which changes nothing', async () => {
    const { planId } = await purchase(a);
    await voidPlan(b, planId).expect(404);
    expect((await rowsOf(planId)).filter((r) => r.status === 'CANCELLED')).toHaveLength(0);
  });
});
