import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';
import { newId } from '../../../src/shared/id';

/**
 * Resposta a uma divergência pelo HTTP real (issue #286): contrato do corpo, resposta com
 * o número de alertas aplicados e recusa à outra casa (I1). Dados sintéticos.
 */
let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Answer A');
  b = await signUp(t, 'Answer B');
});

afterAll(async () => {
  await t?.close();
});

/** A divergence alert of household A with no subject, so no account visibility applies. */
async function alertOf(householdId: string): Promise<string> {
  const discrepancyId = newId();
  await t.prisma.discrepancy.create({
    data: {
      id: discrepancyId,
      householdId,
      type: 'AMOUNT_INCREASE',
      severity: 'HIGH',
      title: 'Teste de contrato',
      explanation: 'Alerta sintético para o contrato HTTP.',
      expectedAmount: '10.00',
      actualAmount: '12.00',
      deltaAmount: '2.00',
      currency: 'EUR',
      detectedByRule: 'test-http-answer',
      ruleVersion: 1,
    },
  });
  const item = await t.prisma.reviewItem.create({
    data: {
      id: newId(),
      householdId,
      kind: 'DISCREPANCY',
      title: 'Teste de contrato',
      discrepancyId,
    },
  });
  return item.id;
}

describe('PATCH /finance/inbox/:id/answer', () => {
  it('rejeita um applyToGroup que não é booleano e nada muda', async () => {
    const id = await alertOf(a.householdId);

    await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'UNDUE_CHARGE', applyToGroup: 'sim' })
      .expect(400);
    expect((await t.prisma.reviewItem.findUniqueOrThrow({ where: { id } })).answer).toBeNull();
  });

  it('responde com o número de alertas aplicados', async () => {
    const id = await alertOf(a.householdId);

    const res = await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', a.cookie)
      .send({ answer: 'UNDUE_CHARGE', note: 'Cobrança já contestada' })
      .expect(200);

    expect(res.body).toEqual({ id, answer: 'UNDUE_CHARGE', status: 'RESOLVED', applied: 1 });
  });

  it('a outra casa não responde a um alerta alheio (I1)', async () => {
    const id = await alertOf(a.householdId);

    await t
      .http()
      .patch(`/api/v1/finance/inbox/${id}/answer`)
      .set('Cookie', b.cookie)
      .send({ answer: 'UNDUE_CHARGE', applyToGroup: true })
      .expect(404);
    const row = await t.prisma.reviewItem.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'OPEN', answer: null });
  });
});
