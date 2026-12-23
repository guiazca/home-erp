import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';
import { newId } from '../../../src/shared/id';

/**
 * Regras da resposta a uma divergência (issue #286) pelo HTTP real: cada motivo é aceite,
 * «Não sei» mantém o alerta aberto, «Outro» exige texto, um alerta fechado não se reabre,
 * a resposta fica auditada e os montantes do alerta nunca mudam. Dados sintéticos.
 */
let t: TestApp;
let a: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Answer Rules A');
});

afterAll(async () => {
  await t?.close();
});

/** A divergence alert of household A, with fixed synthetic amounts. */
async function alertOf(householdId: string): Promise<string> {
  const discrepancyId = newId();
  await t.prisma.discrepancy.create({
    data: {
      id: discrepancyId,
      householdId,
      type: 'AMOUNT_INCREASE',
      severity: 'HIGH',
      title: 'Teste de regras de resposta',
      explanation: 'Alerta sintético para as regras de resposta.',
      expectedAmount: '10.00',
      actualAmount: '12.00',
      deltaAmount: '2.00',
      currency: 'EUR',
      detectedByRule: 'test-answer-rules',
      ruleVersion: 1,
    },
  });
  const item = await t.prisma.reviewItem.create({
    data: { id: newId(), householdId, kind: 'DISCREPANCY', title: 'Teste de regras de resposta', discrepancyId },
  });
  return item.id;
}

describe('PATCH /finance/inbox/:id/answer: regras da resposta a uma divergência', () => {
  const ANSWERS = ['CONTRACT_CHANGE', 'HIGHER_CONSUMPTION', 'UNDUE_CHARGE', 'PERIOD_SETTLEMENT', 'EXCEPTIONAL_EXPENSE', 'OTHER'] as const;

  for (const answer of ANSWERS) {
    it(`aceita o motivo ${answer} e fecha o alerta`, async () => {
      const id = await alertOf(a.householdId);

      const res = await t
        .http()
        .patch(`/api/v1/finance/inbox/${id}/answer`)
        .set('Cookie', a.cookie)
        .send({ answer, note: 'Texto sintético' })
        .expect(200);

      expect(res.body).toMatchObject({ id, answer, status: 'RESOLVED', applied: 1 });
    });
  }

  it('«Não sei» regista o motivo e mantém o alerta aberto', async () => {
    const id = await alertOf(a.householdId);

    const res = await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'DONT_KNOW' })
      .expect(200);

    expect(res.body).toMatchObject({ id, answer: 'DONT_KNOW', status: 'OPEN', applied: 1 });
    const row = await t.prisma.reviewItem.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'OPEN', answer: 'DONT_KNOW' });
    expect(row.resolvedAt).toBeNull();
  });

  it('«Outro» sem texto é recusado e nada muda', async () => {
    const id = await alertOf(a.householdId);

    await t.http().patch(`/api/v1/finance/inbox/${id}/answer`).set('Cookie', a.cookie).send({ answer: 'OTHER' }).expect(400);

    const row = await t.prisma.reviewItem.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'OPEN', answer: null });
  });

  it('um alerta já fechado não se reabre com nova resposta', async () => {
    const id = await alertOf(a.householdId);
    await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'UNDUE_CHARGE', note: 'Primeira resposta' })
      .expect(200);

    await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'CONTRACT_CHANGE', note: 'Segunda resposta, sem facto novo' })
      .expect(400);

    const row = await t.prisma.reviewItem.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'RESOLVED', answer: 'UNDUE_CHARGE', resolution: 'Primeira resposta' });
  });

  it('a resposta fica auditada com o motivo e o texto', async () => {
    const id = await alertOf(a.householdId);

    await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'PERIOD_SETTLEMENT', note: 'Acerto do período anterior' })
      .expect(200);

    const events = await t.prisma.auditEvent.findMany({
      where: { householdId: a.householdId, action: 'inbox.answered', entityId: id },
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.reason).toBe('PERIOD_SETTLEMENT: Acerto do período anterior');
  });

  it('a resposta não altera os montantes do alerta', async () => {
    const id = await alertOf(a.householdId);
    const before = await t.prisma.reviewItem.findUniqueOrThrow({ where: { id }, include: { discrepancy: true } });

    await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'HIGHER_CONSUMPTION', note: 'Consumo maior' })
      .expect(200);

    const after = await t.prisma.discrepancy.findUniqueOrThrow({ where: { id: before.discrepancyId! } });
    expect(after).toMatchObject({
      expectedAmount: before.discrepancy!.expectedAmount,
      actualAmount: before.discrepancy!.actualAmount,
      deltaAmount: before.discrepancy!.deltaAmount,
    });
  });
});
