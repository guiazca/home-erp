import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';
import { makeHousehold } from './helpers';

/**
 * Financial audit FIN-021 (invariant I8, ADR-0058): the trail keeps the values before and after
 * and the id of the request, and the database refuses to rewrite it.
 */
let t: TestApp;
let a: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Audit');
});

afterAll(async () => {
  await t?.close();
});

const eventsOf = (entityId: string) => t.prisma.auditEvent.findMany({ where: { entityId }, orderBy: { occurredAt: 'asc' } });

describe('audit trail', () => {
  it('keeps the values before and after and the id of the request', async () => {
    const created = await t
      .http()
      .post('/api/v1/finance/cards')
      .set('Cookie', a.cookie)
      .set('x-correlation-id', 'audit-it-create-01')
      .send({ name: 'Cartão fictício', currency: 'EUR', creditLimit: '2000.00', closingDay: 1, dueDay: 10, lastFour: '1234' })
      .expect(201);
    await t
      .http()
      .patch(`/api/v1/finance/cards/${created.body.id}`)
      .set('Cookie', a.cookie)
      .set('x-correlation-id', 'audit-it-update-01')
      .send({ creditLimit: '5000.00' })
      .expect(200);

    const [creation, change] = await eventsOf(created.body.id);
    expect(creation!.requestId).toBe('audit-it-create-01');
    expect(change!.requestId).toBe('audit-it-update-01');
    expect(change!.changes).toEqual({ creditLimit: { before: '2000', after: '5000' } });
  });

  it('never stores a whole account number', async () => {
    const res = await t
      .http()
      .post('/api/v1/finance/accounts')
      .set('Cookie', a.cookie)
      .send({ name: 'Conta fictícia', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', iban: 'PT50000201231234567890154' })
      .expect(201);
    const events = await eventsOf(res.body.id);
    expect(JSON.stringify(events)).not.toContain('000201231234567890154');
    expect(events[0]!.changes).toMatchObject({ iban: { before: null, after: '****0154' } });
  });

  it('refuses UPDATE and DELETE on audit events and on revisions', async () => {
    const h = await makeHousehold(t.prisma, 'APPEND');
    const res = await t
      .http()
      .post('/api/v1/finance/accounts')
      .set('Cookie', a.cookie)
      .send({ name: 'Conta só de leitura', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })
      .expect(201);
    const [event] = await eventsOf(res.body.id);
    await expect(t.prisma.auditEvent.update({ where: { id: event!.id }, data: { reason: 'x' } })).rejects.toThrow(/append-only/);
    await expect(t.prisma.auditEvent.delete({ where: { id: event!.id } })).rejects.toThrow(/append-only/);

    const transaction = await t.prisma.transaction.create({
      data: { id: h.householdId, householdId: h.householdId, kind: 'EXPENSE', date: new Date('2026-01-02'), description: 'x' },
    });
    const revision = await t.prisma.transactionRevision.create({
      data: { id: h.incomeCategoryId, transactionId: transaction.id, revision: 1, previousState: {} },
    });
    await expect(t.prisma.transactionRevision.update({ where: { id: revision.id }, data: { reason: 'x' } })).rejects.toThrow(/append-only/);
    await expect(t.prisma.transactionRevision.delete({ where: { id: revision.id } })).rejects.toThrow(/append-only/);

    // They leave with what they belong to: the movement, and the household.
    await t.prisma.transaction.delete({ where: { id: transaction.id } });
    expect(await t.prisma.transactionRevision.count({ where: { id: revision.id } })).toBe(0);
  });

  it('lets the history leave with its household', async () => {
    const h = await makeHousehold(t.prisma, 'CASCADE');
    await t.prisma.auditEvent.create({
      data: { id: h.householdId, householdId: h.householdId, actorType: 'SYSTEM', action: 'x', entityType: 'X', entityId: h.householdId },
    });
    await t.prisma.category.deleteMany({ where: { householdId: h.householdId } });
    await t.prisma.household.delete({ where: { id: h.householdId } });
    expect(await t.prisma.auditEvent.count({ where: { householdId: h.householdId } })).toBe(0);
  });
});
