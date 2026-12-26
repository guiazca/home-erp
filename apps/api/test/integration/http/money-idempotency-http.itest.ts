import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Financial audit FIN-009: the routes that record money require an idempotency key, and a key
 * reused with any other request is refused. Synthetic data.
 */
let t: TestApp;
let s: Session;
let account: string;
let other: string;
let category: string;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  s = await signUp(t, 'Idem HTTP');
  account = await createAccount('Idem source');
  other = await createAccount('Idem target');
  category = (await t.prisma.category.findFirstOrThrow({ where: { householdId: s.householdId, type: 'EXPENSE' } })).id;
});

afterAll(async () => {
  await t?.close();
});

async function createAccount(name: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/accounts')
    .set('Cookie', s.cookie)
    .send({ name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00', openingBalanceDate: '2026-01-01' })
    .expect(201);
  return res.body.id as string;
}

const post = (path: string, body: object) => t.http().post(`/api/v1/finance/${path}`).set('Cookie', s.cookie).send(body);

const expense = () => ({
  accountId: account,
  categoryId: category,
  amount: '10.00',
  currency: 'EUR',
  date: '2026-03-10',
  description: 'Synthetic expense',
});

describe('idempotency key of money routes (FIN-009)', () => {
  it('refuses every money route without a key', async () => {
    const id = randomUUID();
    const bodies: Array<[string, object]> = [
      ['transactions/expense', expense()],
      ['transactions/income', expense()],
      [
        'transactions/transfer',
        { fromAccountId: account, toAccountId: other, amount: '1.00', currency: 'EUR', date: '2026-03-10', description: 'x' },
      ],
      ['transactions/card-payment', { cardId: id, fromAccountId: account, amount: '1.00', date: '2026-03-10' }],
      [
        'transactions/installment-purchase',
        {
          cardId: id,
          categoryId: category,
          totalAmount: '10.00',
          installmentCount: 2,
          currency: 'EUR',
          purchaseDate: '2026-03-10',
          description: 'x',
        },
      ],
      [`benefit-cards/${id}/top-ups`, { amount: '1.00', date: '2026-03-10' }],
      [`benefit-cards/${id}/purchases`, { amount: '1.00', date: '2026-03-10', description: 'x', categoryId: category }],
      [`benefit-cards/${id}/purchases/${id}/reversals`, { amount: '1.00', date: '2026-03-10' }],
    ];
    for (const [path, body] of bodies) {
      const res = await post(path, body);
      expect(res.status, path).toBe(400);
      expect(JSON.stringify(res.body), path).toContain('VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
    }
    expect(await t.prisma.transaction.count({ where: { householdId: s.householdId } })).toBe(0);
  });

  it('replays the same request and refuses the same key with another description, note or merchant', async () => {
    const body = { ...expense(), idempotencyKey: 'http-key-0001' };
    const first = await post('transactions/expense', body).expect(201);
    // The same amount written another way is the same request.
    const again = await post('transactions/expense', { ...body, amount: '10', currency: 'eur' }).expect(201);
    expect(again.body.id).toBe(first.body.id);
    for (const changed of [{ description: 'Another' }, { notes: 'late note' }, { merchantName: 'Shop' }]) {
      await post('transactions/expense', { ...body, ...changed }).expect(409);
    }
    expect(await t.prisma.transaction.count({ where: { householdId: s.householdId, kind: 'EXPENSE' } })).toBe(1);
  });

  it('refuses a transfer key reused with another description', async () => {
    const body = {
      fromAccountId: account,
      toAccountId: other,
      amount: '5.00',
      currency: 'EUR',
      date: '2026-03-10',
      description: 'Move',
      idempotencyKey: 'http-key-0002',
    };
    await post('transactions/transfer', body).expect(201);
    await post('transactions/transfer', body).expect(201);
    await post('transactions/transfer', { ...body, description: 'Other move' }).expect(409);
  });
});
