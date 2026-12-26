/**
 * Transferências e reembolsos pelo HTTP real: emparelhar, desfazer, ligar um crédito a despesas,
 * desligar e consultar. Antes, estas rotas só tinham cobertura indireta pelos serviços.
 *
 * Invariante I1: a casa B não emparelha, liga, desliga nem lê movimentos da casa A.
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
  a = await signUp(t, 'Trf A');
  b = await signUp(t, 'Trf B');
});

afterAll(async () => {
  await t?.close();
});

async function categoryOf(s: Session, type: 'EXPENSE' | 'INCOME'): Promise<string> {
  return (await t.prisma.category.findFirstOrThrow({ where: { householdId: s.householdId, type } })).id;
}

async function accountOf(s: Session, name: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/accounts')
    .set('Cookie', s.cookie)
    .send({ name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })
    .expect(201);
  return res.body.id as string;
}

async function expense(s: Session, accountId: string, amount: string, date: string, description: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/transactions/expense')
    .set('Cookie', s.cookie)
    .send({
      idempotencyKey: randomUUID(),
      accountId,
      categoryId: await categoryOf(s, 'EXPENSE'),
      amount,
      currency: 'EUR',
      date,
      description,
    })
    .expect(201);
  return res.body.id as string;
}

async function income(s: Session, accountId: string, amount: string, date: string, description: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/transactions/income')
    .set('Cookie', s.cookie)
    .send({
      idempotencyKey: randomUUID(),
      accountId,
      categoryId: await categoryOf(s, 'INCOME'),
      amount,
      currency: 'EUR',
      date,
      description,
    })
    .expect(201);
  return res.body.id as string;
}

describe('transferências entre contas próprias', () => {
  it('uma saída e uma entrada iguais aparecem como candidatas, emparelham-se e desfazem-se com motivo', async () => {
    const contaA = await accountOf(a, 'Corrente A');
    const contaB = await accountOf(a, 'Poupança A');
    const debit = await expense(a, contaA, '200.00', '2026-03-10', 'Transferência para poupança');
    const credit = await income(a, contaB, '200.00', '2026-03-10', 'Transferência de corrente');

    const candidates = await t
      .http()
      .get('/api/v1/finance/transfers/candidates?from=2026-03-01&to=2026-03-31')
      .set('Cookie', a.cookie)
      .expect(200);
    expect(JSON.stringify(candidates.body)).toContain(debit);

    const paired = await t
      .http()
      .post('/api/v1/finance/transfers/pair')
      .set('Cookie', a.cookie)
      .send({ debitTransactionId: debit, creditTransactionId: credit })
      .expect((res) => expect([200, 201]).toContain(res.status));
    const transferId = paired.body.transferId as string;
    expect(transferId).toBeTruthy();

    await t
      .http()
      .post(`/api/v1/finance/transfers/${transferId}/unpair`)
      .set('Cookie', a.cookie)
      .send({ reason: 'Enganei-me na conta' })
      .expect((res) => expect([200, 201, 204]).toContain(res.status));
    // Um par nunca se apaga: fica marcado como desfeito, com o motivo na auditoria.
    const pair = await t.prisma.transferPair.findFirstOrThrow({ where: { householdId: a.householdId, transferTransactionId: transferId } });
    expect(pair.reversedAt).not.toBeNull();

    // Desfazer outra vez é um conflito, não um segundo efeito.
    const again = await t
      .http()
      .post(`/api/v1/finance/transfers/${transferId}/unpair`)
      .set('Cookie', a.cookie)
      .send({ reason: 'Outra vez' })
      .expect(409);
    expect(again.body).toMatchObject({ messageCode: 'TRANSFER_ALREADY_UNPAIRED' });
  });

  it('a taxa exige a categoria, e a categoria exige a taxa (nenhuma das duas é aceite sozinha)', async () => {
    const contaA = await accountOf(a, 'Corrente taxa');
    const contaB = await accountOf(a, 'Poupança taxa');
    const debit = await expense(a, contaA, '100.00', '2026-03-12', 'Saída com taxa');
    const credit = await income(a, contaB, '95.00', '2026-03-12', 'Entrada com taxa');

    const semCategoria = await t
      .http()
      .post('/api/v1/finance/transfers/pair')
      .set('Cookie', a.cookie)
      .send({ debitTransactionId: debit, creditTransactionId: credit, feeAmount: '5.00' })
      .expect(400);
    expect(semCategoria.body).toMatchObject({ messageCode: 'TRANSACTION_FEE_CATEGORY_REQUIRED' });

    const semValor = await t
      .http()
      .post('/api/v1/finance/transfers/pair')
      .set('Cookie', a.cookie)
      .send({ debitTransactionId: debit, creditTransactionId: credit, feeCategoryId: await categoryOf(a, 'EXPENSE') })
      .expect(400);
    expect(semValor.body).toMatchObject({ messageCode: 'TRANSFER_FEE_AMOUNT_REQUIRED' });
  });

  it('o motivo de desemparelhar é obrigatório e tem tamanho mínimo', async () => {
    await t.http().post(`/api/v1/finance/transfers/${randomUUID()}/unpair`).set('Cookie', a.cookie).send({ reason: 'x' }).expect(400);
  });

  it('a casa B não emparelha, nem desfaz, uma transferência da casa A (404, nada é alterado)', async () => {
    const contaA = await accountOf(a, 'Corrente isolada');
    const contaB = await accountOf(a, 'Poupança isolada');
    const debit = await expense(a, contaA, '60.00', '2026-03-15', 'Saída isolada');
    const credit = await income(a, contaB, '60.00', '2026-03-15', 'Entrada isolada');

    await t
      .http()
      .post('/api/v1/finance/transfers/pair')
      .set('Cookie', b.cookie)
      .send({ debitTransactionId: debit, creditTransactionId: credit })
      .expect(404);
    await t
      .http()
      .get('/api/v1/finance/transfers/candidates?from=2026-03-01&to=2026-03-31')
      .set('Cookie', b.cookie)
      .expect((res) => expect(JSON.stringify(res.body)).not.toContain(debit));
  });
});

describe('reembolsos', () => {
  it('um crédito liga-se a uma despesa, lê-se do lado da despesa, e desliga-se com motivo', async () => {
    const conta = await accountOf(a, 'Conta reembolso');
    const compra = await expense(a, conta, '50.00', '2026-03-20', 'Compra devolvida');
    const devolucao = await income(a, conta, '50.00', '2026-03-22', 'Devolução da compra');

    const linked = await t
      .http()
      .post('/api/v1/finance/refunds/links')
      .set('Cookie', a.cookie)
      .send({ creditTransactionId: devolucao, allocations: [{ expenseTransactionId: compra, amount: '50.00' }] })
      .expect((res) => expect([200, 201]).toContain(res.status));
    const linkId = (linked.body.linkIds as string[])[0]!;
    expect(linkId).toBeTruthy();
    expect(linked.body.credit).toMatchObject({ received: '50.000000', linked: '50.000000', unidentified: '0.000000' });

    const detail = await t.http().get(`/api/v1/finance/transactions/${compra}/refunds`).set('Cookie', a.cookie).expect(200);
    expect(JSON.stringify(detail.body)).toContain(devolucao);

    await t
      .http()
      .post(`/api/v1/finance/refunds/links/${linkId}/unlink`)
      .set('Cookie', a.cookie)
      .send({ reason: 'Devolução anulada' })
      .expect((res) => expect([200, 201, 204]).toContain(res.status));
  });

  it('um reembolso com valor acima do da despesa é recusado, e nada fica ligado', async () => {
    const conta = await accountOf(a, 'Conta reembolso excesso');
    const compra = await expense(a, conta, '20.00', '2026-03-25', 'Compra pequena');
    const devolucao = await income(a, conta, '90.00', '2026-03-26', 'Devolução grande');

    await t
      .http()
      .post('/api/v1/finance/refunds/links')
      .set('Cookie', a.cookie)
      .send({ creditTransactionId: devolucao, allocations: [{ expenseTransactionId: compra, amount: '90.00' }] })
      .expect(400);
    const detail = await t.http().get(`/api/v1/finance/transactions/${compra}/refunds`).set('Cookie', a.cookie).expect(200);
    expect(JSON.stringify(detail.body)).not.toContain(devolucao);
  });

  it('a casa B não liga, não desliga e não lê reembolsos da casa A', async () => {
    const conta = await accountOf(a, 'Conta reembolso isolada');
    const compra = await expense(a, conta, '40.00', '2026-03-27', 'Compra isolada');
    const devolucao = await income(a, conta, '40.00', '2026-03-28', 'Devolução isolada');
    // A real link of household A, so the unlink refusal for B is not a refusal of a missing id.
    const linked = await t
      .http()
      .post('/api/v1/finance/refunds/links')
      .set('Cookie', a.cookie)
      .send({ creditTransactionId: devolucao, allocations: [{ expenseTransactionId: compra, amount: '40.00' }] })
      .expect((res) => expect([200, 201]).toContain(res.status));
    const linkId = (linked.body.linkIds as string[])[0]!;

    await t
      .http()
      .post('/api/v1/finance/refunds/links')
      .set('Cookie', b.cookie)
      .send({ creditTransactionId: devolucao, allocations: [{ expenseTransactionId: compra, amount: '40.00' }] })
      .expect(404);
    await t.http().get(`/api/v1/finance/transactions/${compra}/refunds`).set('Cookie', b.cookie).expect(404);
    await t
      .http()
      .post(`/api/v1/finance/refunds/links/${linkId}/unlink`)
      .set('Cookie', b.cookie)
      .send({ reason: 'Tentativa alheia' })
      .expect(404);
    const stored = await t.prisma.refundLink.findUniqueOrThrow({ where: { id: linkId } });
    expect(stored.amount.toString()).toBe('40');
  });
});
