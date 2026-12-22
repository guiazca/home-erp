/**
 * Issue #2 (B): cancelar as parcelas futuras de um parcelamento.
 * Só parcelas ainda faturadas em fatura OPEN se cancelam; as de faturas fechadas mantêm-se.
 * Cada cancelamento deixa revisão e auditoria; o extrato é recalculado; outro household não
 * consegue cancelar nem sequer confirmar que o parcelamento existe.
 * Dados sintéticos; base descartável `_it`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';

const { prisma, cards, transactions } = connect();
const OWNER = { role: 'OWNER', personId: null };

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Compra de 6 × 100 EUR em fatura de novembro a abril (cartão fecha dia 20). */
async function plan(householdId: string, categoryId: string) {
  const card = (await cards.create(householdId, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const created = await transactions.createInstallmentPurchase(householdId, {
    cardId: card,
    categoryId,
    totalAmount: '600',
    installmentCount: 6,
    currency: 'EUR',
    purchaseDate: day('2026-11-04'),
    description: 'Sofá sintético',
  });
  return { card, planId: created.planId };
}

describe('cancel the future installments of a plan (issue #2)', () => {
  it('cancels only the installments in open statements, keeps the closed ones and recalculates the card', async () => {
    const H = await makeHousehold(prisma, 'CANCEL-FUTURE');
    const h = H.householdId;
    const { card, planId } = await plan(h, H.expenseCategoryId);

    // Duas primeiras faturas fechadas (não se mexe); as restantes continuam abertas.
    const ordered = await prisma.cardStatement.findMany({ where: { cardId: card }, orderBy: { closingDate: 'asc' } });
    await prisma.cardStatement.updateMany({
      where: { id: { in: ordered.slice(0, 2).map((s) => s.id) } },
      data: { status: 'CLOSED' },
    });

    const result = await transactions.cancelFutureInstallments(h, planId, 'Desisti da compra', OWNER);

    expect(result.cancelledCount).toBe(4);
    expect(result.keptSequences).toEqual([1, 2]);
    expect(result.planCancelled).toBe(false);

    const installments = await prisma.installment.findMany({ where: { planId }, orderBy: { sequence: 'asc' } });
    expect(installments.map((i) => i.status)).toEqual(['BILLED', 'BILLED', 'CANCELLED', 'CANCELLED', 'CANCELLED', 'CANCELLED']);

    const cancelled = await prisma.transaction.findMany({
      where: { householdId: h, installment: { planId, sequence: { gte: 3 } } },
      select: { status: true },
    });
    expect(cancelled).toHaveLength(4);
    expect(cancelled.every((t) => t.status === 'CANCELLED')).toBe(true);

    // Histórico: uma revisão e uma auditoria por parcela cancelada, e uma auditoria do conjunto.
    expect(await prisma.transactionRevision.count({ where: { transaction: { householdId: h, installment: { planId } } } })).toBe(4);
    expect(await prisma.auditEvent.count({ where: { householdId: h, action: 'installment_plan.future_cancelled' } })).toBe(1);

    // O extrato fechado mantém o seu total; o cartão só conta as parcelas que sobram.
    const after = await prisma.cardStatement.findMany({ where: { cardId: card }, orderBy: { closingDate: 'asc' } });
    expect(Number(after[0]!.totalAmount)).toBe(100);
    expect(Number(after[1]!.totalAmount)).toBe(100);
    expect(Number(after[2]!.totalAmount)).toBe(0);
  }, 60_000);

  it('when nothing stays, the plan is marked cancelled, and a second call is refused', async () => {
    const H = await makeHousehold(prisma, 'CANCEL-ALL');
    const h = H.householdId;
    const { planId } = await plan(h, H.expenseCategoryId);

    const result = await transactions.cancelFutureInstallments(h, planId, 'Devolvido na totalidade', OWNER);
    expect(result.cancelledCount).toBe(6);
    expect(result.planCancelled).toBe(true);
    expect((await prisma.installmentPlan.findUniqueOrThrow({ where: { id: planId } })).isCancelled).toBe(true);

    await expect(transactions.cancelFutureInstallments(h, planId, 'Outra vez', OWNER)).rejects.toMatchObject({
      response: { messageCode: 'INSTALLMENT_PLAN_ALREADY_CANCELLED' },
    });
  }, 60_000);

  it('refuses, and changes nothing, when every installment is already in a closed statement', async () => {
    const H = await makeHousehold(prisma, 'CANCEL-NONE');
    const h = H.householdId;
    const { card, planId } = await plan(h, H.expenseCategoryId);
    await prisma.cardStatement.updateMany({ where: { cardId: card }, data: { status: 'CLOSED' } });

    await expect(transactions.cancelFutureInstallments(h, planId, 'Nada a cancelar', OWNER)).rejects.toMatchObject({
      response: { messageCode: 'INSTALLMENT_PLAN_NOTHING_TO_CANCEL' },
    });
    expect(await prisma.installment.count({ where: { planId, status: 'CANCELLED' } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { householdId: h, action: 'installment_plan.future_cancelled' } })).toBe(0);
  }, 60_000);

  it('another household cannot cancel the plan, and gets the same answer as for a missing plan', async () => {
    const A = await makeHousehold(prisma, 'CANCEL-OWNER');
    const B = await makeHousehold(prisma, 'CANCEL-OTHER');
    const { planId } = await plan(A.householdId, A.expenseCategoryId);

    await expect(transactions.cancelFutureInstallments(B.householdId, planId, 'Intruso', OWNER)).rejects.toMatchObject({
      response: { messageCode: 'INSTALLMENT_PLAN_NOT_FOUND' },
    });
    expect(await prisma.installment.count({ where: { planId, status: 'CANCELLED' } })).toBe(0);
  }, 60_000);
});
