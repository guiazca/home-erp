import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Cartões de alimentação, faturas de fornecedores e calendário financeiro pelo HTTP
 * real. Cobre o contrato das rotas (validação, códigos de estado), a idempotência de
 * um carregamento repetido com a mesma chave, e o isolamento entre casas (I1) em
 * cada rota que recebe um id. Dados sintéticos; datas fixas em 2026.
 */
let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Ben A');
  b = await signUp(t, 'Ben B');
});

afterAll(async () => {
  await t?.close();
});

async function categoryOf(s: Session, type: 'EXPENSE' | 'INCOME'): Promise<string> {
  return (
    await t.prisma.category.findFirstOrThrow({
      where: { householdId: s.householdId, type },
    })
  ).id;
}

async function createBenefitCard(s: Session, name: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/benefit-cards')
    .set('Cookie', s.cookie)
    .send({
      name,
      currency: 'EUR',
      issuerName: 'Emissor sintético',
      lastFour: '4321',
    })
    .expect(201);
  return res.body.id as string;
}

describe('cartões de alimentação', () => {
  it('cria, carrega, compra, lista movimentos e devolve a visão mensal e o relatório', async () => {
    const card = await createBenefitCard(a, 'Cartão refeição sintético');
    const category = await categoryOf(a, 'EXPENSE');

    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/top-ups`)
      .set('Cookie', a.cookie)
      .send({
        amount: '200.00',
        date: '2026-03-01',
        description: 'Carregamento sintético',
        idempotencyKey: 'topup-sintetico-01',
      })
      .expect(201);

    const purchase = await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/purchases`)
      .set('Cookie', a.cookie)
      .send({ idempotencyKey: randomUUID(), amount: '18.40', date: '2026-03-02', description: 'Almoço sintético', categoryId: category })
      .expect(201);

    const movements = await t.http().get(`/api/v1/finance/benefit-cards/${card}/movements`).set('Cookie', a.cookie).expect(200);
    expect(JSON.stringify(movements.body)).toContain('Almoço sintético');

    await t.http().get('/api/v1/finance/benefit-cards?month=2026-03-15').set('Cookie', a.cookie).expect(200);
    await t.http().get('/api/v1/finance/benefit-cards/report?month=2026-03-15').set('Cookie', a.cookie).expect(200);

    // Estorno ligado à compra: fica registado sem apagar a compra.
    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/purchases/${purchase.body.id}/reversals`)
      .set('Cookie', a.cookie)
      .send({
        amount: '18.40',
        date: '2026-03-03',
        description: 'Estorno sintético',
        idempotencyKey: 'reversal-sintetico-01',
      })
      .expect(201);
  });

  it('repetir o mesmo carregamento com a mesma chave não duplica o saldo (idempotência)', async () => {
    const card = await createBenefitCard(a, 'Cartão idempotente');
    const body = {
      amount: '50.00',
      date: '2026-03-04',
      description: 'Carregamento repetido',
      idempotencyKey: 'topup-repetido-01',
    };

    await t.http().post(`/api/v1/finance/benefit-cards/${card}/top-ups`).set('Cookie', a.cookie).send(body);
    await t.http().post(`/api/v1/finance/benefit-cards/${card}/top-ups`).set('Cookie', a.cookie).send(body);

    const rows = await t.prisma.transaction.count({
      where: {
        householdId: a.householdId,
        description: 'Carregamento repetido',
      },
    });
    expect(rows).toBe(1);
  });

  it('recusa montantes com vírgula ou sem chave válida', async () => {
    const card = await createBenefitCard(a, 'Cartão validação');
    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/top-ups`)
      .set('Cookie', a.cookie)
      .send({ idempotencyKey: randomUUID(), amount: '10,00', date: '2026-03-01' })
      .expect(400);
    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/top-ups`)
      .set('Cookie', a.cookie)
      .send({ amount: '10.00', date: '2026-03-01', idempotencyKey: 'curta' })
      .expect(400);
  });

  it('a pré-visualização dá o que a compra tira do cartão, sem gravar nada, e a compra confirma-o', async () => {
    const card = await createBenefitCard(a, 'Cartão pré-visualizado');
    const base = `/api/v1/finance/benefit-cards/${card}`;
    await t
      .http()
      .post(`${base}/top-ups`)
      .set('Cookie', a.cookie)
      .send({ amount: '20.00', date: '2026-03-01', idempotencyKey: 'topup-previsao-01' })
      .expect(201);
    const before = await t.prisma.transaction.count({ where: { householdId: a.householdId } });
    const preview = (body: object) => t.http().post(`${base}/purchases/preview`).set('Cookie', a.cookie).send(body);

    const mixed = await preview({ amount: '30.30', otherAmount: '10.20' }).expect(200);
    expect(mixed.body).toEqual({ cardAmount: '20.100000', balance: '20.000000', balanceAfter: '-0.100000', overdraws: true });
    const exact = await preview({ amount: '20.00' }).expect(200);
    expect(exact.body).toEqual({ cardAmount: '20.000000', balance: '20.000000', balanceAfter: '0.000000', overdraws: false });
    // The rest paid elsewhere has to leave something for the card, and the currency has two decimals.
    await preview({ amount: '10.00', otherAmount: '10.00' }).expect(400);
    await preview({ amount: '10.001' }).expect(400);
    await preview({ amount: '10,00' }).expect(400);
    expect(await t.prisma.transaction.count({ where: { householdId: a.householdId } })).toBe(before);

    // The purchase itself takes what the preview said.
    const account = await t
      .http()
      .post('/api/v1/finance/accounts')
      .set('Cookie', a.cookie)
      .send({ name: 'Conta do resto', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '50.00' })
      .expect(201);
    await t
      .http()
      .post(`${base}/purchases`)
      .set('Cookie', a.cookie)
      .send({
        idempotencyKey: randomUUID(),
        amount: '30.30',
        date: '2026-03-02',
        description: 'Compra mista prevista',
        categoryId: await categoryOf(a, 'EXPENSE'),
        otherPayment: { accountId: account.body.id, amount: '10.20' },
      })
      .expect(201);
    const after = await preview({ amount: '1.00' }).expect(200);
    expect(after.body.balance).toBe('-0.100000');
  });

  it('as contas que podem pagar o resto são ativas, da moeda do cartão e desta casa', async () => {
    const card = await createBenefitCard(a, 'Cartão com contas');
    const create = async (s: Session, name: string, currency: string) =>
      (
        await t
          .http()
          .post('/api/v1/finance/accounts')
          .set('Cookie', s.cookie)
          .send({ name, kind: 'ASSET', type: 'CHECKING', currency })
          .expect(201)
      ).body.id as string;
    const usable = await create(a, 'Conta que paga', 'EUR');
    const archived = await create(a, 'Conta arquivada', 'EUR');
    await t.http().post(`/api/v1/finance/accounts/${archived}/archive`).set('Cookie', a.cookie).expect(201);
    const real = await create(a, 'Conta em reais', 'BRL');
    const foreign = await create(b, 'Conta da outra casa', 'EUR');

    const res = await t.http().get(`/api/v1/finance/benefit-cards/${card}/payment-accounts`).set('Cookie', a.cookie).expect(200);
    const ids = (res.body as { id: string }[]).map((x) => x.id);
    expect(ids).toContain(usable);
    for (const other of [archived, real, foreign, card]) expect(ids).not.toContain(other);
  });

  it('a outra casa não carrega, não compra, não lê movimentos nem altera o cartão (I1)', async () => {
    const card = await createBenefitCard(a, 'Cartão privado');
    const category = await categoryOf(b, 'EXPENSE');

    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/top-ups`)
      .set('Cookie', b.cookie)
      .send({ idempotencyKey: randomUUID(), amount: '5.00', date: '2026-03-01' })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/purchases`)
      .set('Cookie', b.cookie)
      .send({ idempotencyKey: randomUUID(), amount: '5.00', date: '2026-03-01', description: 'Intrusão', categoryId: category })
      .expect(404);
    await t.http().get(`/api/v1/finance/benefit-cards/${card}/movements`).set('Cookie', b.cookie).expect(404);
    await t.http().get(`/api/v1/finance/benefit-cards/${card}/payment-accounts`).set('Cookie', b.cookie).expect(404);
    await t
      .http()
      .post(`/api/v1/finance/benefit-cards/${card}/purchases/preview`)
      .set('Cookie', b.cookie)
      .send({ amount: '5.00' })
      .expect(404);
    await t.http().patch(`/api/v1/finance/benefit-cards/${card}`).set('Cookie', b.cookie).send({ name: 'Roubado' }).expect(404);
    await t.http().post(`/api/v1/finance/benefit-cards/${card}/archive`).set('Cookie', b.cookie).expect(404);
  });

  it('arquiva e reativa o cartão da própria casa', async () => {
    const card = await createBenefitCard(a, 'Cartão a arquivar');
    await t.http().post(`/api/v1/finance/benefit-cards/${card}/archive`).set('Cookie', a.cookie).expect(201);
    await t.http().post(`/api/v1/finance/benefit-cards/${card}/reactivate`).set('Cookie', a.cookie).expect(201);
  });
});

describe('faturas de fornecedores', () => {
  async function createProvider(s: Session, name: string): Promise<string> {
    const res = await t
      .http()
      .post('/api/v1/finance/providers')
      .set('Cookie', s.cookie)
      .send({ name, serviceType: 'ELECTRICITY', country: 'PT' })
      .expect(201);
    return res.body.id as string;
  }

  const billBody = (providerId: string, totalAmount = '80.00') => ({
    providerId,
    billNumber: 'FT-SINT-1',
    periodStart: '2026-02-01',
    periodEnd: '2026-02-28',
    issueDate: '2026-03-01',
    dueDate: '2026-03-15',
    totalAmount,
    currency: 'EUR',
  });

  it('cria uma fatura, consulta a liquidação e o histórico, e recusa uma redução sem dinheiro devolvido', async () => {
    const provider = await createProvider(a, 'Fornecedor sintético');
    const bill = await t.http().post('/api/v1/finance/bills').set('Cookie', a.cookie).send(billBody(provider)).expect(201);

    await t.http().get(`/api/v1/finance/bills/${bill.body.id}/settlement`).set('Cookie', a.cookie).expect(200);
    await t.http().get(`/api/v1/finance/bills/history/${provider}`).set('Cookie', a.cookie).expect(200);
    await t.http().get(`/api/v1/finance/bills/list/${provider}`).set('Cookie', a.cookie).expect(200);

    // Redução só sobre dinheiro devolvido (ADR-0022): sem devolução, a regra recusa-a.
    const refused = await t
      .http()
      .post(`/api/v1/finance/bills/${bill.body.id}/adjustments`)
      .set('Cookie', a.cookie)
      .send({ kind: 'REDUCTION', amount: '10.00', note: 'Desconto sintético' })
      .expect(400);
    expect(refused.body.detail).toContain('excede o que está por regularizar');
  });

  it('recusa um total com vírgula e um tipo de ajuste desconhecido', async () => {
    const provider = await createProvider(a, 'Fornecedor validação');
    await t.http().post('/api/v1/finance/bills').set('Cookie', a.cookie).send(billBody(provider, '80,00')).expect(400);

    const bill = await t.http().post('/api/v1/finance/bills').set('Cookie', a.cookie).send(billBody(provider)).expect(201);
    await t
      .http()
      .post(`/api/v1/finance/bills/${bill.body.id}/adjustments`)
      .set('Cookie', a.cookie)
      .send({ kind: 'APAGAR', amount: '1.00' })
      .expect(400);
  });

  it('a outra casa não lê a liquidação, não ajusta e não vê o histórico do fornecedor alheio (I1)', async () => {
    const provider = await createProvider(a, 'Fornecedor privado');
    const bill = await t.http().post('/api/v1/finance/bills').set('Cookie', a.cookie).send(billBody(provider)).expect(201);

    await t.http().get(`/api/v1/finance/bills/${bill.body.id}/settlement`).set('Cookie', b.cookie).expect(404);
    await t
      .http()
      .post(`/api/v1/finance/bills/${bill.body.id}/adjustments`)
      .set('Cookie', b.cookie)
      .send({ kind: 'REDUCTION', amount: '1.00' })
      .expect(404);

    const seen = await t.http().get(`/api/v1/finance/bills/history/${provider}`).set('Cookie', b.cookie);
    expect(seen.status).toBe(200);
    expect(seen.body).toEqual([]);
    expect(JSON.stringify(seen.body ?? {})).not.toContain(bill.body.id);
  });
});

describe('calendário financeiro', () => {
  it('cria um evento, lista-o no intervalo, altera-o e marca uma ocorrência como paga', async () => {
    const created = await t
      .http()
      .post('/api/v1/finance/calendar/events')
      .set('Cookie', a.cookie)
      .send({
        title: 'Renda sintética',
        startDate: '2026-03-05',
        frequency: 'MONTHLY',
        amount: '650.00',
        currency: 'EUR',
      })
      .expect(201);
    const id = created.body.id as string;

    const list = await t.http().get('/api/v1/finance/calendar?from=2026-03-01&to=2026-03-31').set('Cookie', a.cookie).expect(200);
    expect(JSON.stringify(list.body)).toContain('Renda sintética');

    await t.http().get(`/api/v1/finance/calendar/events/${id}`).set('Cookie', a.cookie).expect(200);
    await t.http().patch(`/api/v1/finance/calendar/events/${id}`).set('Cookie', a.cookie).send({ title: 'Renda sintética v2' }).expect(200);
    await t
      .http()
      .put(`/api/v1/finance/calendar/events/${id}/occurrences/2026-03-05`)
      .set('Cookie', a.cookie)
      .send({ status: 'PAID' })
      .expect(200);
  });

  it('recusa um intervalo com data inválida e um filtro de estado desconhecido', async () => {
    await t.http().get('/api/v1/finance/calendar?from=2026-13-01&to=2026-03-31').set('Cookie', a.cookie).expect(400);
    await t.http().get('/api/v1/finance/calendar?from=2026-03-01&to=2026-03-31&status=INVENTADO').set('Cookie', a.cookie).expect(400);
  });

  it('a outra casa não lê, altera nem marca como paga uma ocorrência alheia (I1)', async () => {
    const created = await t
      .http()
      .post('/api/v1/finance/calendar/events')
      .set('Cookie', a.cookie)
      .send({ title: 'Evento privado', startDate: '2026-03-10' })
      .expect(201);
    const id = created.body.id as string;

    await t.http().get(`/api/v1/finance/calendar/events/${id}`).set('Cookie', b.cookie).expect(404);
    await t.http().patch(`/api/v1/finance/calendar/events/${id}`).set('Cookie', b.cookie).send({ title: 'Roubado' }).expect(404);
    await t
      .http()
      .put(`/api/v1/finance/calendar/events/${id}/occurrences/2026-03-10`)
      .set('Cookie', b.cookie)
      .send({ status: 'PAID' })
      .expect(404);
  });
});
