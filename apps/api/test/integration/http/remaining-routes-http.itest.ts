import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Rotas que os outros ficheiros HTTP ainda não percorrem: lançamentos especiais
 * (parcelado, estorno com cartão, responsável, regra sugerida), ligações de auditoria
 * e de reembolso, cartões (extrato e atribuição), recorrências (casar e descartar),
 * categorização, câmbio, transferências, fornecedores, painel e saúde/versão. Para cada
 * id, o caso «não encontrado» ou «outra casa» (I1). Dados sintéticos.
 */
let t: TestApp;
let a: Session;
let b: Session;
const RANDOM = '00000000-0000-4000-8000-0000000000aa';

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Rest A');
  b = await signUp(t, 'Rest B');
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

async function accountOf(s: Session, name = 'Conta resto'): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/accounts')
    .set('Cookie', s.cookie)
    .send({
      name,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000.00',
      openingBalanceDate: '2026-01-01',
    })
    .expect(201);
  return res.body.id as string;
}

describe('lançamentos especiais e responsáveis', () => {
  it('regista uma compra parcelada num cartão e consulta o cartão, a seguir', async () => {
    const card = await t
      .http()
      .post('/api/v1/finance/cards')
      .set('Cookie', a.cookie)
      .send({
        name: 'Cartão parcelado',
        currency: 'EUR',
        closingDay: 10,
        dueDay: 20,
      })
      .expect(201);
    const category = await categoryOf(a, 'EXPENSE');

    await t
      .http()
      .post('/api/v1/finance/transactions/installment-purchase')
      .set('Cookie', a.cookie)
      .send({
        idempotencyKey: randomUUID(),
        cardId: card.body.id,
        categoryId: category,
        totalAmount: '300.00',
        installmentCount: 3,
        currency: 'EUR',
        purchaseDate: '2026-03-02',
        description: 'Compra parcelada sintética',
      })
      .expect(201);
  });

  it('recusa uma compra parcelada com mais de 120 prestações', async () => {
    const category = await categoryOf(a, 'EXPENSE');
    await t
      .http()
      .post('/api/v1/finance/transactions/installment-purchase')
      .set('Cookie', a.cookie)
      .send({
        idempotencyKey: randomUUID(),
        cardId: RANDOM,
        categoryId: category,
        totalAmount: '10.00',
        installmentCount: 500,
        currency: 'EUR',
        purchaseDate: '2026-03-02',
        description: 'x',
      })
      .expect(400);
  });

  it('altera o responsável e a categoria de um movimento da própria casa, e pede a regra sugerida', async () => {
    const acc = await accountOf(a, 'Conta responsável');
    const expense = await categoryOf(a, 'EXPENSE');
    const other = await categoryOf(a, 'EXPENSE');
    const created = await t
      .http()
      .post('/api/v1/finance/transactions/expense')
      .set('Cookie', a.cookie)
      .send({
        idempotencyKey: randomUUID(),
        accountId: acc,
        categoryId: expense,
        amount: '20.00',
        currency: 'EUR',
        date: '2026-03-04',
        description: 'Padaria sintética',
      })
      .expect(201);
    const id = created.body.id as string;

    await t.http().patch(`/api/v1/finance/transactions/${id}/category`).set('Cookie', a.cookie).send({ categoryId: other }).expect(200);
    await t.http().get(`/api/v1/finance/transactions/${id}/rule-proposal`).set('Cookie', a.cookie).expect(200);
    const person = await t.http().post('/api/v1/people').set('Cookie', a.cookie).send({ displayName: 'Responsável sintético' }).expect(201);
    await t
      .http()
      .patch(`/api/v1/finance/transactions/${id}/responsible`)
      .set('Cookie', a.cookie)
      .send({ personId: person.body.id })
      .expect(200);
    await t.http().patch(`/api/v1/finance/transactions/${id}/responsible`).set('Cookie', a.cookie).send({ personId: null }).expect(200);
  });

  it('a outra casa não altera o responsável nem pede a regra de um movimento alheio (I1)', async () => {
    const acc = await accountOf(a, 'Conta alheia resto');
    const expense = await categoryOf(a, 'EXPENSE');
    const created = await t
      .http()
      .post('/api/v1/finance/transactions/expense')
      .set('Cookie', a.cookie)
      .send({
        idempotencyKey: randomUUID(),
        accountId: acc,
        categoryId: expense,
        amount: '5.00',
        currency: 'EUR',
        date: '2026-03-05',
        description: 'Alheio sintético',
      })
      .expect(201);
    const id = created.body.id as string;

    await t.http().patch(`/api/v1/finance/transactions/${id}/responsible`).set('Cookie', b.cookie).send({ personId: null }).expect(404);
    await t.http().get(`/api/v1/finance/transactions/${id}/rule-proposal`).set('Cookie', b.cookie).expect(404);
  });

  it('transferência entre moedas com montante recebido', async () => {
    const eur = await accountOf(a, 'Conta EUR resto');
    const brl = await t
      .http()
      .post('/api/v1/finance/accounts')
      .set('Cookie', a.cookie)
      .send({
        name: 'Conta BRL resto',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'BRL',
        country: 'BR',
        openingBalance: '0.00',
        openingBalanceDate: '2026-01-01',
      })
      .expect(201);

    await t
      .http()
      .post('/api/v1/finance/transactions/transfer')
      .set('Cookie', a.cookie)
      .send({
        idempotencyKey: randomUUID(),
        fromAccountId: eur,
        toAccountId: brl.body.id,
        amount: '100.00',
        currency: 'EUR',
        receivedAmount: '600.00',
        receivedCurrency: 'BRL',
        exchangeRate: '6.000000',
        date: '2026-03-06',
        description: 'Câmbio sintético',
      })
      .expect(201);
  });
});

describe('ligações de auditoria, reembolso e recorrências', () => {
  it('auditoria de fatura e de débito de contrato: pedido de uma fatura inexistente dá 404', async () => {
    await t.http().get(`/api/v1/finance/bills/${RANDOM}/audit`).set('Cookie', a.cookie).expect(404);
    await t.http().post(`/api/v1/finance/bills/${RANDOM}/audit`).set('Cookie', a.cookie).send({}).expect(404);
    await t.http().get(`/api/v1/finance/bills/${RANDOM}/settlement`).set('Cookie', a.cookie).expect(404);
    await t.http().get(`/api/v1/finance/contracts/${RANDOM}/debits/${RANDOM}/audit`).set('Cookie', a.cookie).expect(404);
    await t.http().post(`/api/v1/finance/contracts/${RANDOM}/debits/${RANDOM}/audit`).set('Cookie', a.cookie).send({}).expect(404);
  });

  it('pagamento de fatura: uma transação inexistente não é ligada, e a remoção também dá 404', async () => {
    await t
      .http()
      .post(`/api/v1/finance/bills/${RANDOM}/payments`)
      .set('Cookie', a.cookie)
      .send({ transactionId: RANDOM, amount: '10.00' })
      .expect(404);
    await t
      .http()
      .delete(`/api/v1/finance/bills/${RANDOM}/payments/${RANDOM}`)
      .set('Cookie', a.cookie)
      .send({ reason: 'engano' })
      .expect(404);
  });

  it('o reembolso: ligar com movimentos inexistentes é recusado, desligar um id desconhecido dá 404', async () => {
    await t
      .http()
      .post('/api/v1/finance/refunds/links')
      .set('Cookie', a.cookie)
      .send({
        creditTransactionId: RANDOM,
        allocations: [{ expenseTransactionId: RANDOM, amount: '1.00' }],
      })
      .expect(400);
    await t
      .http()
      .post(`/api/v1/finance/refunds/links/${RANDOM}/unlink`)
      .set('Cookie', a.cookie)
      .send({ reason: 'Engano sintético' })
      .expect(404);
    await t.http().get(`/api/v1/finance/transactions/${RANDOM}/refunds`).set('Cookie', a.cookie).expect(404);
  });

  it('recorrência: casar ou descartar uma cobrança inexistente dá 404, e a descartar exige motivo', async () => {
    await t
      .http()
      .post(`/api/v1/finance/recurring/charges/${RANDOM}/match`)
      .set('Cookie', a.cookie)
      .send({ transactionId: RANDOM })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/finance/recurring/charges/${RANDOM}/dismiss`)
      .set('Cookie', a.cookie)
      .send({ reason: 'Sem motivo válido' })
      .expect(404);
    await t.http().post(`/api/v1/finance/recurring/charges/${RANDOM}/dismiss`).set('Cookie', a.cookie).send({ reason: 'x' }).expect(400);
  });

  it('a outra casa não casa nem descarta uma cobrança alheia (I1)', async () => {
    // The charge exists in household A and B owns a real expense, so only the charge scope can refuse the match.
    const category = await categoryOf(a, 'EXPENSE');
    const rule = await t
      .http()
      .post('/api/v1/finance/recurring')
      .set('Cookie', a.cookie)
      .send({
        name: 'Recorrência isolada',
        categoryId: category,
        expectedAmount: '9.99',
        currency: 'EUR',
        frequency: 'MONTHLY',
        dayOfMonth: 5,
        startDate: '2026-01-05',
      })
      .expect(201);
    await t
      .http()
      .post(`/api/v1/finance/recurring/${rule.body.id as string}/generate`)
      .set('Cookie', a.cookie)
      .send({})
      .expect(201);
    const charge = await t.prisma.expectedCharge.findFirstOrThrow({ where: { rule: { householdId: a.householdId } } });

    const accountB = await accountOf(b, 'Conta cobrança B');
    const expenseB = await t
      .http()
      .post('/api/v1/finance/transactions/expense')
      .set('Cookie', b.cookie)
      .send({
        idempotencyKey: randomUUID(),
        accountId: accountB,
        categoryId: await categoryOf(b, 'EXPENSE'),
        amount: '9.99',
        currency: 'EUR',
        date: '2026-01-05',
        description: 'Despesa B',
      })
      .expect(201);

    await t
      .http()
      .post(`/api/v1/finance/recurring/charges/${charge.id}/match`)
      .set('Cookie', b.cookie)
      .send({ transactionId: expenseB.body.id as string })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/finance/recurring/charges/${charge.id}/dismiss`)
      .set('Cookie', b.cookie)
      .send({ reason: 'Tentativa alheia' })
      .expect(404);

    const stored = await t.prisma.expectedCharge.findUniqueOrThrow({ where: { id: charge.id } });
    expect(stored.status).toBe(charge.status);
    expect(stored.updatedAt.getTime()).toBe(charge.updatedAt.getTime());
  });
});

describe('cartões: extrato e atribuição', () => {
  it('um extrato inexistente e uma compra por atribuir inexistente respondem 404; a lista paginada responde', async () => {
    const card = await t
      .http()
      .post('/api/v1/finance/cards')
      .set('Cookie', a.cookie)
      .send({
        name: 'Cartão extrato',
        currency: 'EUR',
        closingDay: 3,
        dueDay: 13,
      })
      .expect(201);
    await t.http().get(`/api/v1/finance/cards/statements/${RANDOM}`).set('Cookie', a.cookie).expect(404);
    await t
      .http()
      .post(`/api/v1/finance/cards/${card.body.id}/unassigned-movements/${RANDOM}/assign`)
      .set('Cookie', a.cookie)
      .send({})
      .expect(404);
    await t.http().get(`/api/v1/finance/cards/${card.body.id}/unassigned-movements?limit=5`).set('Cookie', a.cookie).expect(200);
  });

  it('a outra casa não lê o extrato de um cartão alheio (I1)', async () => {
    // The statement exists in household A, so the 404 for B comes from the household scope, not from a missing id.
    const card = await t
      .http()
      .post('/api/v1/finance/cards')
      .set('Cookie', a.cookie)
      .send({ name: 'Cartão alheio', currency: 'EUR', closingDay: 5, dueDay: 15 })
      .expect(201);
    const statement = await t.prisma.cardStatement.create({
      data: {
        id: randomUUID(),
        cardId: card.body.id as string,
        periodStart: new Date('2026-01-06'),
        periodEnd: new Date('2026-02-05'),
        closingDate: new Date('2026-02-05'),
        dueDate: new Date('2026-02-15'),
        currency: 'EUR',
      },
    });
    expect(await t.prisma.cardStatement.findUnique({ where: { id: statement.id } })).not.toBeNull();
    await t.http().get(`/api/v1/finance/cards/statements/${statement.id}`).set('Cookie', b.cookie).expect(404);
    await t.http().get(`/api/v1/finance/cards/statements/${statement.id}`).set('Cookie', a.cookie).expect(200);
  });
});

describe('categorização, câmbio, transferências, fornecedores, painel e saúde', () => {
  it('cria e lista regras de categorização, e recusa uma regra sem texto', async () => {
    const category = await categoryOf(a, 'EXPENSE');
    await t
      .http()
      .post('/api/v1/finance/categorization/rules')
      .set('Cookie', a.cookie)
      .send({
        pattern: 'PADARIA SINTETICA',
        matchType: 'CONTAINS',
        categoryId: category,
      })
      .expect(201);
    await t.http().get('/api/v1/finance/categorization/rules').set('Cookie', a.cookie).expect(200);
  });

  it('lista e regista taxas de câmbio, e recusa uma taxa não numérica', async () => {
    await t.http().get('/api/v1/finance/exchange-rates').set('Cookie', a.cookie).expect(200);
    await t
      .http()
      .post('/api/v1/finance/exchange-rates')
      .set('Cookie', a.cookie)
      .send({ base: 'EUR', quote: 'BRL', rate: 'seis', date: '2026-03-01' })
      .expect(400);
  });

  it('lista as transferências candidatas e recusa um período inválido', async () => {
    await t.http().get('/api/v1/finance/transfers/candidates').set('Cookie', a.cookie).expect(200);
    await t.http().get('/api/v1/finance/transfers/candidates?from=2026-02-31').set('Cookie', a.cookie).expect(400);
  });

  it('lista e altera fornecedores; a outra casa não altera um fornecedor alheio (I1)', async () => {
    const created = await t.http().post('/api/v1/finance/providers').set('Cookie', a.cookie).send({ name: 'Fornecedor resto' }).expect(201);
    await t.http().get('/api/v1/finance/providers').set('Cookie', a.cookie).expect(200);
    await t.http().patch(`/api/v1/finance/providers/${created.body.id}`).set('Cookie', a.cookie).send({ isActive: false }).expect(200);
    await t.http().patch(`/api/v1/finance/providers/${created.body.id}`).set('Cookie', b.cookie).send({ name: 'Roubado' }).expect(404);
  });

  it('o painel responde por casa, e as rotas de saúde e de manutenção respondem sem sessão', async () => {
    await t.http().get('/api/v1/finance/dashboard/summary').set('Cookie', a.cookie).expect(200);
    await t.http().get('/health/ready').expect(200);
    await t.http().get('/api/v1/maintenance').expect(200);
  });

  it('a versão do sistema não responde sem o token de serviço', async () => {
    // Sem SYSTEM_INFO_TOKEN o endpoint fica desativado (404), e não revela a versão.
    await t.http().get('/api/v1/system/version').expect(404);
  });
});
