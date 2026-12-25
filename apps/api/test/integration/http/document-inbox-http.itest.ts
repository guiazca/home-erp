import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';
import { issueApiToken } from '../../../src/platform/cli/api-token';

/**
 * Rotas HTTP da caixa de documentos (controller): entradas inválidas que o controller
 * recusa antes do serviço, e a credencial de submissão (ADR-0037/0038): só submete QR,
 * nunca lê a pilha nem aprova. Dados sintéticos; QR inventado.
 */
// Synthetic QR: every value is invented.
const RAW =
  'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT SINT/1*H:ATSINT-1*I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:abcd*R:1234';
const RANDOM = '00000000-0000-4000-8000-0000000000aa';

let t: TestApp;
let a: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Inbox HTTP A');
});

afterAll(async () => {
  await t?.close();
});

describe('caixa de documentos: entradas do controller', () => {
  it('ignores an invalid cursor and a non-positive limit, answering the first page', async () => {
    const res = await t.http().get('/api/v1/finance/documents/inbox?cursor=nao-e-uuid&limit=0').set('Cookie', a.cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it('accepts a valid limit', async () => {
    const res = await t.http().get('/api/v1/finance/documents/inbox?limit=5').set('Cookie', a.cookie);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
  });

  it('answers not found for an approve or reject id that is not a UUID', async () => {
    const approve = await t
      .http()
      .post('/api/v1/finance/documents/inbox/nao-e-uuid/approve')
      .set('Cookie', a.cookie)
      .send({ categoryId: RANDOM, currency: 'EUR', accountId: RANDOM });
    expect(approve.status).toBe(404);
    expect(approve.body).toMatchObject({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });

    const reject = await t.http().post('/api/v1/finance/documents/inbox/nao-e-uuid/reject').set('Cookie', a.cookie);
    expect(reject.status).toBe(404);
  });

  it('refuses an approval that names both an account and a card, or neither', async () => {
    const both = await t
      .http()
      .post(`/api/v1/finance/documents/inbox/${RANDOM}/approve`)
      .set('Cookie', a.cookie)
      .send({ categoryId: RANDOM, currency: 'EUR', accountId: RANDOM, cardId: RANDOM });
    expect(both.status).toBe(400);
    expect(both.body).toMatchObject({ messageCode: 'DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE' });

    const neither = await t
      .http()
      .post(`/api/v1/finance/documents/inbox/${RANDOM}/approve`)
      .set('Cookie', a.cookie)
      .send({ categoryId: RANDOM, currency: 'EUR' });
    expect(neither.status).toBe(400);
    expect(neither.body).toMatchObject({ messageCode: 'DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE' });
  });

  it('lets a submission credential send a QR, recorded as an AI submission', async () => {
    const token = await issueApiToken(t.prisma, a.email, 7, { inbox: true });
    const res = await t.http().post('/api/v1/finance/documents/inbox/qr').set('Authorization', `Bearer ${token}`).send({ raw: RAW });
    expect(res.status).toBeLessThan(300);

    const audit = await t.prisma.auditEvent.findFirst({
      where: { householdId: a.householdId, action: 'document_inbox.submitted' },
      orderBy: { id: 'desc' },
    });
    expect(audit?.actorType).toBe('AI');
  });

  it('refuses a submission credential that was not issued with the inbox flag', async () => {
    const token = await issueApiToken(t.prisma, a.email, 7);
    const res = await t.http().post('/api/v1/finance/documents/inbox/qr').set('Authorization', `Bearer ${token}`).send({ raw: RAW });
    expect(res.status).toBe(403);
  });

  it('refuses to record a euro document in another currency, and leaves it pending', async () => {
    const raw = RAW.replace('FT SINT/1', 'FT SINT/2').replace('ATSINT-1', 'ATSINT-2');
    await t.http().post('/api/v1/finance/documents/inbox/qr').set('Cookie', a.cookie).send({ raw }).expect(201);
    const pending = () => t.http().get('/api/v1/finance/documents/inbox').set('Cookie', a.cookie).expect(200);
    const id = (await pending()).body.items.find((i: { documentNumber: string }) => i.documentNumber === 'FT SINT/2').id as string;
    const account = async (currency: string) =>
      (
        await t
          .http()
          .post('/api/v1/finance/accounts')
          .set('Cookie', a.cookie)
          .send({ name: `Conta ${currency}`, kind: 'ASSET', type: 'CHECKING', currency })
          .expect(201)
      ).body.id as string;
    const categoryId = (await t.prisma.category.findFirstOrThrow({ where: { householdId: a.householdId, type: 'EXPENSE' } })).id;
    const approve = (accountId: string, currency: string) =>
      t.http().post(`/api/v1/finance/documents/inbox/${id}/approve`).set('Cookie', a.cookie).send({ accountId, categoryId, currency });

    // 123.00 EUR must never become 123.00 BRL.
    const refused = await approve(await account('BRL'), 'BRL');
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ messageCode: 'DOCUMENT_CURRENCY_FIXED' });
    expect((await pending()).body.items.map((i: { id: string }) => i.id)).toContain(id);
    expect(await t.prisma.transaction.count({ where: { householdId: a.householdId } })).toBe(0);

    await approve(await account('EUR'), 'EUR').expect(201);
    const recorded = await t.prisma.transaction.findFirstOrThrow({ where: { householdId: a.householdId }, include: { postings: true } });
    expect(recorded.postings.every((p) => p.currency === 'EUR')).toBe(true);
  });

  it('keeps a read-only credential away from the pending pile and from approvals', async () => {
    const token = await issueApiToken(t.prisma, a.email, 7, { inbox: true });
    const list = await t.http().get('/api/v1/finance/documents/inbox').set('Authorization', `Bearer ${token}`);
    expect(list.status).toBeGreaterThanOrEqual(400);

    const approve = await t
      .http()
      .post(`/api/v1/finance/documents/inbox/${RANDOM}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ categoryId: RANDOM, currency: 'EUR', accountId: RANDOM });
    expect(approve.status).toBeGreaterThanOrEqual(400);
  });
});
