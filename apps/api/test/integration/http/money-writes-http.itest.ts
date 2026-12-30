/**
 * Escritas de dinheiro que só tinham teste no serviço, agora pela rota HTTP real: pagar o extrato
 * de um cartão, corrigir uma despesa, corrigir e anular uma fatura, casar uma cobrança, ligar um
 * carregamento ao banco, editar um cartão de benefícios, apagar um evento e rejeitar um documento.
 *
 * Em cada rota: o efeito no saldo (oráculo próprio: `balanceOf` e somas exatas), a partida dobrada,
 * e a outra casa, que recebe 404 e não muda nada (invariante I1). Dados sintéticos, datas fixas.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, fixedAmount, unbalancedMovements } from '../helpers';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

let t: TestApp;
let a: Session;
let b: Session;
let category: string;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Dinheiro A');
  b = await signUp(t, 'Dinheiro B');
  category = (await t.prisma.category.findFirstOrThrow({ where: { householdId: a.householdId, type: 'EXPENSE' } })).id;
});

afterAll(async () => {
  await t?.close();
});

type Method = 'get' | 'post' | 'patch' | 'delete';
const call = (s: Session, method: Method, path: string, body: object = {}) =>
  t.http()[method](`/api/v1/finance/${path}`).set('Cookie', s.cookie).send(body);

async function accountOf(s: Session, name: string): Promise<string> {
  const body = {
    name,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000.00',
    openingBalanceDate: '2026-01-01',
  };
  return (await call(s, 'post', 'accounts', body).expect(201)).body.id as string;
}

async function expenseOf(source: { accountId: string } | { cardId: string }, amount: string, date = '2026-03-05'): Promise<string> {
  const body = {
    ...source,
    idempotencyKey: randomUUID(),
    categoryId: category,
    amount,
    currency: 'EUR',
    date,
    description: `Despesa sintética ${amount}`,
  };
  return (await call(a, 'post', 'transactions/expense', body).expect(201)).body.id as string;
}

const balance = async (accountId: string) => fixedAmount(await balanceOf(t.prisma, a.householdId, accountId), 2);
const movements = () => t.prisma.transaction.count({ where: { householdId: a.householdId } });
const expectBalancedBooks = async () => expect(await unbalancedMovements(t.prisma, a.householdId)).toEqual([]);

describe('pagar o extrato de um cartão', () => {
  it('tira o dinheiro da conta uma só vez, mesmo com o pedido repetido', async () => {
    const accountId = await accountOf(a, 'Conta que paga');
    const card = await call(a, 'post', 'cards', { name: 'Cartão a pagar', currency: 'EUR', closingDay: 10, dueDay: 20 }).expect(201);
    await expenseOf({ cardId: card.body.id }, '80.25');
    const pay = {
      cardId: card.body.id,
      fromAccountId: accountId,
      amount: '80.25',
      date: '2026-03-20',
      idempotencyKey: randomUUID(),
    };

    const first = await call(a, 'post', 'transactions/card-payment', pay).expect(201);
    const again = await call(a, 'post', 'transactions/card-payment', pay).expect(201);

    expect(again.body.id).toBe(first.body.id);
    expect(await balance(accountId)).toBe('919.75');
    const statement = await t.prisma.transaction.findUniqueOrThrow({
      where: { id: first.body.id },
      select: { kind: true, cardStatement: { select: { cardId: true } } },
    });
    expect(statement).toEqual({ kind: 'CARD_PAYMENT', cardStatement: { cardId: card.body.id } });
    await expectBalancedBooks();
  });

  it('a outra casa não paga com esta conta nem este cartão, e nada é escrito (I1)', async () => {
    const accountId = await accountOf(a, 'Conta alheia');
    const card = await call(a, 'post', 'cards', { name: 'Cartão alheio', currency: 'EUR', closingDay: 10, dueDay: 20 }).expect(201);
    await expenseOf({ cardId: card.body.id }, '30.00');
    const before = await movements();

    const body = { cardId: card.body.id, fromAccountId: accountId, amount: '30.00', date: '2026-03-20', idempotencyKey: randomUUID() };
    await call(b, 'post', 'transactions/card-payment', body).expect(404);

    expect(await movements()).toBe(before);
    expect(await balance(accountId)).toBe('1000.00');
  });
});

describe('corrigir uma despesa', () => {
  const correction = (accountId: string, amount: string) => ({
    accountId,
    categoryId: category,
    amount,
    currency: 'EUR',
    date: '2026-03-06',
    description: 'Despesa corrigida',
    reason: 'Valor mal escrito',
  });

  it('anula a original e grava a nova: o saldo só conta a corrigida', async () => {
    const accountId = await accountOf(a, 'Conta corrigida');
    const id = await expenseOf({ accountId }, '100.00');

    const done = await call(a, 'post', `transactions/${id}/correct`, correction(accountId, '10.00')).expect(201);

    expect(await balance(accountId)).toBe('990.00');
    const rows = await t.prisma.transaction.findMany({ where: { id: { in: [id, done.body.id] } }, select: { id: true, status: true } });
    expect(rows.find((r) => r.id === id)?.status).toBe('CANCELLED');
    expect(rows.find((r) => r.id === done.body.id)?.status).not.toBe('CANCELLED');
    await expectBalancedBooks();
  });

  it('repetir a correção responde conflito e não grava uma segunda despesa', async () => {
    const accountId = await accountOf(a, 'Conta repetida');
    const id = await expenseOf({ accountId }, '50.00');
    await call(a, 'post', `transactions/${id}/correct`, correction(accountId, '5.00')).expect(201);

    const again = await call(a, 'post', `transactions/${id}/correct`, correction(accountId, '5.00')).expect(409);

    expect(again.body).toMatchObject({ messageCode: 'TRANSACTION_ALREADY_CORRECTED' });
    expect(await balance(accountId)).toBe('995.00');
  });

  it('a outra casa não corrige este movimento (I1)', async () => {
    const accountId = await accountOf(a, 'Conta protegida');
    const id = await expenseOf({ accountId }, '20.00');

    await call(b, 'post', `transactions/${id}/correct`, correction(accountId, '1.00')).expect(404);

    expect(await balance(accountId)).toBe('980.00');
  });
});

describe('corrigir, analisar e anular uma fatura', () => {
  const period = (month: string, totalAmount: string) => ({
    billNumber: `FT-${month}`,
    periodStart: `2026-${month}-01`,
    periodEnd: `2026-${month}-28`,
    issueDate: `2026-${month}-28`,
    dueDate: `2026-${month}-28`,
    totalAmount,
  });

  async function billOf(providerId: string, month: string, totalAmount: string): Promise<string> {
    return (await call(a, 'post', 'bills', { providerId, currency: 'EUR', ...period(month, totalAmount) }).expect(201)).body.id as string;
  }
  async function providerOf(name: string): Promise<string> {
    return (await call(a, 'post', 'providers', { name, serviceType: 'ELECTRICITY', country: 'PT' }).expect(201)).body.id as string;
  }
  const stored = async (id: string) => {
    const bill = await t.prisma.bill.findUniqueOrThrow({ where: { id } });
    return { total: fixedAmount(bill.totalAmount, 2), number: bill.billNumber };
  };

  it('corrige o total da própria fatura, e a outra casa recebe 404', async () => {
    const id = await billOf(await providerOf('Luz corrigida'), '02', '80.00');

    await call(b, 'patch', `bills/${id}`, period('02', '1.00')).expect(404);
    expect(await stored(id)).toEqual({ total: '80.00', number: 'FT-02' });

    await call(a, 'patch', `bills/${id}`, period('02', '88.40')).expect(200);
    expect(await stored(id)).toEqual({ total: '88.40', number: 'FT-02' });
  });

  it('avisa uma só vez quando o valor dispara, e a outra casa não pede a análise', async () => {
    const provider = await providerOf('Luz que dispara');
    await billOf(provider, '02', '50.00');
    const id = await billOf(provider, '03', '100.00');
    const alerts = () => t.prisma.discrepancy.count({ where: { billId: id, detectedByRule: 'bill-variance-decomposition' } });

    await call(b, 'post', `bills/${id}/analyse`).expect(404);
    expect(await alerts()).toBe(0);

    const first = await call(a, 'post', `bills/${id}/analyse`).expect(201);
    await call(a, 'post', `bills/${id}/analyse`).expect(201);

    expect(first.body).toEqual({ discrepancies: 1 });
    expect(await alerts()).toBe(1);
  });

  it('anula com motivo: fica marcada como anulada e fechada a correções, e a outra casa não a anula', async () => {
    const provider = await providerOf('Luz anulada');
    const id = await billOf(provider, '02', '70.00');
    const voided = async (): Promise<boolean> => {
      const { body } = await call(a, 'get', `bills/list/${provider}`).expect(200);
      return body.items.find((bill: { id: string }) => bill.id === id).voided as boolean;
    };
    expect(await voided()).toBe(false);

    await call(a, 'post', `bills/${id}/void`, { reason: '   ' }).expect(400);
    await call(b, 'post', `bills/${id}/void`, { reason: 'Não é minha' }).expect(404);
    expect(await voided()).toBe(false);

    await call(a, 'post', `bills/${id}/void`, { reason: 'Duplicada' }).expect(201);
    expect(await voided()).toBe(true);
    // Voided once: it is not corrected afterwards.
    expect((await call(a, 'patch', `bills/${id}`, period('02', '1.00'))).status).toBe(400);
    expect((await stored(id)).total).toBe('70.00');
  });
});

describe('casar uma cobrança recorrente com o movimento', () => {
  it('liga uma vez; a segunda ligação é recusada e a outra casa recebe 404', async () => {
    const accountId = await accountOf(a, 'Conta da renda');
    const rule = await call(a, 'post', 'recurring', {
      name: 'Renda sintética',
      categoryId: category,
      accountId,
      expectedAmount: '500.00',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 5,
      startDate: '2026-01-05',
    }).expect(201);
    await call(a, 'post', `recurring/${rule.body.id}/generate`).expect(201);
    const [charge, other] = await t.prisma.expectedCharge.findMany({ where: { ruleId: rule.body.id }, orderBy: { dueDate: 'asc' } });
    const transactionId = await expenseOf({ accountId }, '500.00', '2026-01-05');

    await call(b, 'post', `recurring/charges/${charge!.id}/match`, { transactionId }).expect(404);
    expect((await t.prisma.expectedCharge.findUniqueOrThrow({ where: { id: charge!.id } })).status).not.toBe('MATCHED');

    const done = await call(a, 'post', `recurring/charges/${charge!.id}/match`, { transactionId }).expect(201);
    expect(done.body).toMatchObject({ matched: true });
    expect((await t.prisma.transaction.findUniqueOrThrow({ where: { id: transactionId } })).expectedChargeId).toBe(charge!.id);

    // One movement settles one charge only.
    const refused = await call(a, 'post', `recurring/charges/${other!.id}/match`, { transactionId }).expect(400);
    expect(refused.body).toMatchObject({ messageCode: 'RECURRING_TRANSACTION_ALREADY_LINKED' });
  });
});

describe('cartão de benefícios', () => {
  it('confirma a origem bancária sugerida de um carregamento, e recusa uma que não foi sugerida', async () => {
    const accountId = await accountOf(a, 'Conta do empregador');
    const card = await call(a, 'post', 'benefit-cards', { name: 'Refeição ligada', currency: 'EUR' }).expect(201);
    const topUp = { amount: '60.00', date: '2026-03-05', idempotencyKey: randomUUID() };
    await call(a, 'post', `benefit-cards/${card.body.id}/top-ups`, topUp).expect(201);
    // The bank side of a load is a transfer that leaves an account of the household.
    const transfer = {
      fromAccountId: accountId,
      toAccountId: await accountOf(a, 'Conta de passagem'),
      amount: '60.00',
      currency: 'EUR',
      date: '2026-03-05',
      description: 'Carregamento do cartão',
      idempotencyKey: randomUUID(),
    };
    const bank = (await call(a, 'post', 'transactions/transfer', transfer).expect(201)).body.id as string;
    const unrelated = await expenseOf({ accountId }, '7.00', '2026-03-05');
    const { body } = await call(a, 'get', `benefit-cards/${card.body.id}/top-up-matches`).expect(200);
    const topUpId = body.matches[0].topUpId as string;
    const decide = (bankTransactionId: string) =>
      call(a, 'post', `benefit-cards/${card.body.id}/top-up-links`, { topUpId, bankTransactionId, decision: 'CONFIRMED' });

    const refused = await decide(unrelated).expect(400);
    expect(refused.body).toMatchObject({ messageCode: 'BENEFIT_MATCH_NOT_SUGGESTED' });

    await decide(bank).expect(201);
    const links = await t.prisma.benefitTopUpLink.findMany({ where: { topUpId }, select: { bankTransactionId: true, status: true } });
    expect(links).toEqual([{ bankTransactionId: bank, status: 'CONFIRMED' }]);
  });

  it('muda o nome do próprio cartão; a outra casa recebe 404 e o nome fica', async () => {
    const card = await call(a, 'post', 'benefit-cards', { name: 'Refeição', currency: 'EUR' }).expect(201);
    const name = async () => {
      const overview = await call(a, 'get', 'benefit-cards').expect(200);
      return overview.body.cards.find((c: { id: string }) => c.id === card.body.id)?.name as string;
    };

    await call(b, 'patch', `benefit-cards/${card.body.id}`, { name: 'Roubado' }).expect(404);
    expect(await name()).toBe('Refeição');
    await call(a, 'patch', `benefit-cards/${card.body.id}`, { name: 'Refeição 2026' }).expect(200);
    expect(await name()).toBe('Refeição 2026');
  });
});

describe('apagar e rejeitar', () => {
  it('apaga o próprio evento do calendário; a outra casa não o apaga', async () => {
    const event = await call(a, 'post', 'calendar/events', { title: 'Seguro', startDate: '2026-04-01', frequency: 'MONTHLY' }).expect(201);

    await call(b, 'delete', `calendar/events/${event.body.id}`).expect(404);
    await call(a, 'get', `calendar/events/${event.body.id}`).expect(200);
    await call(a, 'delete', `calendar/events/${event.body.id}`).expect(204);
    await call(a, 'get', `calendar/events/${event.body.id}`).expect(404);
  });

  it('rejeitar um documento tira-o da pilha sem criar despesa; a outra casa não o rejeita', async () => {
    // Synthetic QR: every value is invented.
    const raw =
      'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT REJ/1*H:ATREJ-1*I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:abcd*R:1234';
    await call(a, 'post', 'documents/inbox/qr', { raw }).expect(201);
    const pending = async (): Promise<string[]> =>
      (await call(a, 'get', 'documents/inbox').expect(200)).body.items.map((i: { id: string }) => i.id);
    const [id] = await pending();
    const before = await movements();

    await call(b, 'post', `documents/inbox/${id}/reject`).expect(404);
    expect(await pending()).toEqual([id]);

    await call(a, 'post', `documents/inbox/${id}/reject`).expect(201);
    expect(await pending()).toEqual([]);
    expect(await movements()).toBe(before);
  });
});
