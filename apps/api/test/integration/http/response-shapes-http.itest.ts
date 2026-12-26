import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Financial audit FIN-023: accounts, categories and cancellations answer with presentation
 * objects, never the stored row, and never a whole bank account number. Synthetic data.
 */
let t: TestApp;
let s: Session;

const IBAN = 'PT50000000000000000001234';
const ACCOUNT_FIELDS = [
  'country',
  'currency',
  'holderPersonId',
  'ibanMasked',
  'id',
  'institutionId',
  'institutionName',
  'kind',
  'name',
  'notes',
  'openingBalance',
  'openingBalanceDate',
  'sortOrder',
  'status',
  'type',
  'updatedAt',
];
const CATEGORY_FIELDS = ['color', 'icon', 'id', 'isArchived', 'name', 'parentId', 'sortOrder', 'type'];

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  s = await signUp(t, 'Shapes HTTP');
});

afterAll(async () => {
  await t?.close();
});

const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
  t.http()[method](`/api/v1/finance/${path}`).set('Cookie', s.cookie);

const fields = (body: object) => Object.keys(body).sort();
const storedIban = async (id: string) => (await t.prisma.financialAccount.findUniqueOrThrow({ where: { id } })).iban;

describe('response shapes (FIN-023)', () => {
  it('an account is presented with a masked IBAN, and editing it keeps the stored one', async () => {
    const created = await api('post', 'accounts')
      .send({ name: 'Shapes', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100.00', iban: IBAN })
      .expect(201);
    const id = created.body.id as string;
    const read = await api('get', `accounts/${id}`).expect(200);
    for (const body of [created.body, read.body]) {
      expect(fields(body)).toEqual(ACCOUNT_FIELDS);
      expect(body.ibanMasked).toBe('••••1234');
      expect(body.openingBalance).toBe('100.000000');
      expect(JSON.stringify(body)).not.toContain(IBAN);
    }

    // What the edit form of the web sends: no IBAN at all.
    const saved = await api('patch', `accounts/${id}`)
      .send({ name: 'Shapes renamed', notes: '', institutionName: 'Banco Fictício', expectedUpdatedAt: read.body.updatedAt })
      .expect(200);
    expect(fields(saved.body)).toEqual(ACCOUNT_FIELDS);
    expect(saved.body).toMatchObject({ ibanMasked: '••••1234', institutionName: 'Banco Fictício' });
    expect(await storedIban(id)).toBe(IBAN);

    // A client that sends back what it was shown is refused, not believed.
    await api('patch', `accounts/${id}`).send({ iban: saved.body.ibanMasked }).expect(400);
    await api('patch', `accounts/${id}`).send({ iban: '****1234' }).expect(400);
    expect(await storedIban(id)).toBe(IBAN);

    const listed = await api('get', 'accounts').expect(200);
    const exported = await api('get', 'reports/export/transactions.json?from=2026-01-01&to=2026-12-31').expect(200);
    expect(JSON.stringify([listed.body, exported.body])).not.toContain(IBAN);

    // Removing it stays possible, and is explicit.
    const cleared = await api('patch', `accounts/${id}`).send({ iban: null }).expect(200);
    expect(cleared.body.ibanMasked).toBeNull();
  });

  it('a category and a cancellation carry only their presentation fields', async () => {
    const created = await api('post', 'categories').send({ name: 'Shapes category', type: 'EXPENSE' }).expect(201);
    expect(fields(created.body)).toEqual(CATEGORY_FIELDS);
    const updated = await api('patch', `categories/${created.body.id}`).send({ name: 'Shapes category 2' }).expect(200);
    expect(fields(updated.body)).toEqual(CATEGORY_FIELDS);

    const account = await api('post', 'accounts')
      .send({ name: 'Shapes cancel', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100.00' })
      .expect(201);
    const expense = await api('post', 'transactions/expense')
      .send({
        idempotencyKey: randomUUID(),
        accountId: account.body.id,
        categoryId: created.body.id,
        amount: '1.00',
        currency: 'EUR',
        date: '2026-03-10',
        description: 'Synthetic',
      })
      .expect(201);
    const cancelled = await api('delete', `transactions/${expense.body.id}`).send({ reason: 'synthetic test' }).expect(200);
    expect(cancelled.body).toEqual({ id: expense.body.id, status: 'CANCELLED' });
  });
});
