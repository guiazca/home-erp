/**
 * Isolamento nas rotas que ainda não tinham teste HTTP de outra casa: ligação de movimentos
 * de benefícios, sugestões de *top-up*, fim de série no calendário e reembolso de cartão.
 *
 * Invariante I1: a casa B nunca vê nem altera um id da casa A. A resposta é 404 (não 403,
 * para não revelar que o id existe), e nada é escrito. Cada teste afirma os dois.
 *
 * Dados sintéticos; datas fixas em 2026.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Iso A');
  b = await signUp(t, 'Iso B');
});

afterAll(async () => {
  await t?.close();
});

async function categoryOf(s: Session, type: 'EXPENSE' | 'INCOME'): Promise<string> {
  return (await t.prisma.category.findFirstOrThrow({ where: { householdId: s.householdId, type } })).id;
}

async function benefitCardOf(s: Session): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/benefit-cards')
    .set('Cookie', s.cookie)
    .send({ name: 'Refeição A', currency: 'EUR' })
    .expect(201);
  return res.body.id as string;
}

describe('benefícios: ids de outra casa não são lidos nem ligados', () => {
  it('as sugestões de movimentos bancários de um cartão alheio respondem 404', async () => {
    const cardA = await benefitCardOf(a);
    await t.http().get(`/api/v1/finance/benefit-cards/${cardA}/top-up-matches`).set('Cookie', b.cookie).expect(404);
    // O mesmo cartão continua visível para a dona.
    await t.http().get(`/api/v1/finance/benefit-cards/${cardA}/top-up-matches`).set('Cookie', a.cookie).expect(200);
  });

  it('confirmar ou rejeitar um carregamento alheio respondem 404, e nenhuma ligação é criada', async () => {
    const cardA = await benefitCardOf(a);
    const before = await t.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM finance.benefit_top_up_links`;
    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${cardA}/top-up-links`)
      .set('Cookie', b.cookie)
      .send({ topUpId: randomUUID(), bankTransactionId: randomUUID(), decision: 'CONFIRMED' })
      .expect(404);
    const after = await t.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*)::bigint AS n FROM finance.benefit_top_up_links`;
    expect(after[0]!.n).toBe(before[0]!.n);
  });
});

describe('calendário: fim de série de um evento alheio', () => {
  it('a casa B não consegue terminar a série de um evento da casa A, e a A continua a vê-lo', async () => {
    const created = await t
      .http()
      .post('/api/v1/finance/calendar/events')
      .set('Cookie', a.cookie)
      .send({ title: 'Assinatura A', startDate: '2026-03-01', frequency: 'MONTHLY' })
      .expect(201);
    const eventId = created.body.id as string;

    await t.http().post(`/api/v1/finance/calendar/events/${eventId}/end-series`).set('Cookie', b.cookie).send({}).expect(404);
    await t.http().get(`/api/v1/finance/calendar/events/${eventId}`).set('Cookie', a.cookie).expect(200);

    // The refusal must happen before any write: the series stays open and nothing is audited.
    const stored = await t.prisma.calendarEvent.findUniqueOrThrow({ where: { id: eventId } });
    expect(stored.endDate).toBeNull();
    const audits = await t.prisma.auditEvent.count({ where: { entityId: eventId, action: 'calendar.series_ended' } });
    expect(audits).toBe(0);
  });
});

describe('reembolso de cartão: ids de outra casa no corpo do pedido', () => {
  async function cardOf(s: Session): Promise<string> {
    const res = await t
      .http()
      .post('/api/v1/finance/cards')
      .set('Cookie', s.cookie)
      .send({ name: 'Cartão A', currency: 'EUR', closingDay: 20, dueDay: 28 })
      .expect(201);
    return res.body.id as string;
  }

  async function purchaseOf(s: Session, cardId: string): Promise<string> {
    const res = await t
      .http()
      .post('/api/v1/finance/transactions/expense')
      .set('Cookie', s.cookie)
      .send({
        idempotencyKey: randomUUID(),
        cardId,
        categoryId: await categoryOf(s, 'EXPENSE'),
        amount: '30.00',
        currency: 'EUR',
        date: '2026-03-05',
        description: 'Compra A',
      })
      .expect(201);
    return res.body.id as string;
  }

  it('uma compra da casa A não pode ser reembolsada pela casa B, e nada é criado na casa B', async () => {
    const cardA = await cardOf(a);
    const purchaseA = await purchaseOf(a, cardA);
    const cardB = await cardOf(b);
    const before = await t.prisma.transaction.count({ where: { householdId: b.householdId } });

    await t
      .http()
      .post('/api/v1/finance/transactions/card-refund')
      .set('Cookie', b.cookie)
      .send({
        cardId: cardB,
        categoryId: await categoryOf(b, 'INCOME'),
        amount: '30.00',
        date: '2026-03-10',
        description: 'Reembolso alheio',
        purchaseTransactionId: purchaseA,
        idempotencyKey: `iso-${randomUUID()}`,
      })
      // Exact status: a 400 from validation must not pass as isolation (senior review L4-01).
      .expect(404)
      .expect((res) => {
        expect(res.body).toMatchObject({ messageCode: 'TRANSACTION_PURCHASE_NOT_ON_CARD' });
      });

    expect(await t.prisma.transaction.count({ where: { householdId: b.householdId } })).toBe(before);
  });

  it('um cartão da casa A não pode ser usado num reembolso pela casa B', async () => {
    const cardA = await cardOf(a);
    const before = await t.prisma.transaction.count({ where: { householdId: b.householdId } });

    await t
      .http()
      .post('/api/v1/finance/transactions/card-refund')
      .set('Cookie', b.cookie)
      .send({
        cardId: cardA,
        categoryId: await categoryOf(b, 'INCOME'),
        amount: '5.00',
        date: '2026-03-11',
        description: 'Cartão alheio',
        idempotencyKey: `iso-${randomUUID()}`,
      })
      .expect(404);

    expect(await t.prisma.transaction.count({ where: { householdId: b.householdId } })).toBe(before);
  });
});
