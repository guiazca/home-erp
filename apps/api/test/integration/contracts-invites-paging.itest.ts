/** DE-12, issue #173: cursor paging of contract history, contract bills and invitations. Synthetic data only. */
import { randomBytes } from 'node:crypto';
import { refusalOf } from './refusal-text';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { AuthService } from '../../src/platform/auth/auth.service';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const providers = new ProvidersService(prisma);
const instance = new InstanceService(prisma);
const throttle = new CredentialThrottle();
const invites = new InvitesService(prisma, instance, throttle);
const authService = new AuthService(prisma, instance, invites, throttle);

const PASSWORD = 'dummy-palavra-passe-de-teste';
const email = (label: string) => `${label}-${newId().slice(-12)}@exemplo.local`;
let admin: { userId: string; householdId: string };

beforeAll(async () => {
  await prisma.$connect();
  // Shared disposable database: this run's first user is the instance administrator (as in people.itest.ts).
  await instance.settings();
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
  admin = await authService.register({ email: email('admin-paging'), password: PASSWORD, displayName: 'Pessoa Admin' });
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId, registrationOpen: false } });
});
afterAll(async () => {
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true, adminUserId: null } });
  await prisma.$disconnect();
});

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Walks every page with `limit`, failing if a page repeats or never ends. */
async function walk<T>(fetch: (cursor?: string) => Promise<Page<T>>, limit: number): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 1000; page++) {
    const result = await fetch(cursor);
    expect(result.items.length).toBeLessThanOrEqual(limit);
    all.push(...result.items);
    if (!result.nextCursor) return all;
    cursor = result.nextCursor;
  }
  throw new Error('the cursor never ended');
}

/** A contract with a provider in a fresh household, the way contracts-audit.itest.ts builds one. */
async function contractFixture(label: string) {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: 'Telecom Ficticia', serviceType: 'telecom' });
  const contract = await contracts.create(H.householdId, {
    providerId: provider.id,
    name: 'Internet',
    currency: 'EUR',
    startDate: '2026-01-01',
    contractedAmount: '39.90',
  });
  return { ...H, providerId: provider.id, contractId: contract.id };
}

/** Audit events on a contract. Some share an instant, so that only the id breaks the tie. */
async function contractEvents(householdId: string, contractId: string, total: number) {
  const data = Array.from({ length: total }, (_, i) => ({
    id: newId(),
    householdId,
    actorType: 'HUMAN' as const,
    action: 'contract.updated',
    entityType: 'Contract',
    entityId: contractId,
    reason: `change ${i}`,
    occurredAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 3) * 86_400_000),
  }));
  await prisma.auditEvent.createMany({ data });
  return data;
}

describe('contract history is paged with a cursor (DE-12)', () => {
  it('returns every event exactly once, newest first, across more than 100 events', async () => {
    const C = await contractFixture('PAG-HIST');
    await contractEvents(C.householdId, C.contractId, 105);
    // Every event of the contract, creation included, in the order the database holds them.
    const all = await prisma.auditEvent.findMany({
      where: { householdId: C.householdId, entityType: 'Contract', entityId: C.contractId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    });
    const seen = await walk((cursor) => contracts.history(C.householdId, C.contractId, { limit: 36, cursor }), 36);
    expect(seen.map((e) => e.changes)).toEqual(all.map((e) => e.reason));
    expect(seen).toHaveLength(all.length);
    expect(all.length).toBeGreaterThan(100);
  });

  it('uses a default page of 50 and gives a next cursor while more events remain', async () => {
    const C = await contractFixture('PAG-HIST-DEF');
    await contractEvents(C.householdId, C.contractId, 60);
    const first = await contracts.history(C.householdId, C.contractId);
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
  });

  it('answers an unknown cursor with an empty page', async () => {
    const C = await contractFixture('PAG-HIST-UNK');
    await contractEvents(C.householdId, C.contractId, 5);
    expect(await contracts.history(C.householdId, C.contractId, { limit: 2, cursor: newId() })).toEqual({ items: [], nextCursor: null });
  });

  it('answers an event of another contract, even of the same household, with an empty page', async () => {
    const C = await contractFixture('PAG-HIST-OTHER');
    const other = await providers.create(C.householdId, { name: 'Outro fornecedor' });
    const sibling = await contracts.create(C.householdId, {
      providerId: other.id,
      name: 'Seguro',
      currency: 'EUR',
      startDate: '2026-01-01',
      contractedAmount: '10.00',
    });
    await contractEvents(C.householdId, C.contractId, 5);
    const [siblingEvent] = await contractEvents(C.householdId, sibling.id, 3);
    expect(await contracts.history(C.householdId, C.contractId, { limit: 2, cursor: siblingEvent!.id })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('another household gets nothing, even with the cursor of a row of this contract', async () => {
    const C = await contractFixture('PAG-HIST-ISO');
    const [event] = await contractEvents(C.householdId, C.contractId, 5);
    const other = await makeHousehold(prisma, 'PAG-HIST-ISO-B');
    const foreign = await contractFixture('PAG-HIST-ISO-C');
    await expect(await refusalOf(contracts.history(other.householdId, C.contractId, { limit: 2 }))).toContain('Contrato não encontrado.');
    await expect(contracts.history(foreign.householdId, foreign.contractId, { limit: 2, cursor: event!.id })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });
});

describe('contract bills are paged with a cursor (DE-12)', () => {
  /** 40 bills: more than the 36 the list used to show; eight periods of five bills share a period end. */
  async function manyBills(C: { householdId: string; providerId: string; contractId: string }, total = 40) {
    const rows = Array.from({ length: total }, (_, i) => {
      const end = new Date(Date.UTC(2026, 0, 31) + Math.floor(i / 5) * 31 * 86_400_000);
      return {
        id: newId(),
        householdId: C.householdId,
        providerId: C.providerId,
        contractId: C.contractId,
        periodStart: new Date(end.getTime() - 30 * 86_400_000),
        periodEnd: end,
        issueDate: end,
        dueDate: end,
        totalAmount: '39.90',
        currency: 'EUR',
      };
    });
    await prisma.bill.createMany({ data: rows });
    return rows;
  }

  it('lists every bill exactly once, newest period first, with ties broken by id', async () => {
    const C = await contractFixture('PAG-BILL');
    const rows = await manyBills(C);
    const expected = [...rows]
      .sort((x, y) => y.periodEnd.getTime() - x.periodEnd.getTime() || (y.id < x.id ? -1 : y.id > x.id ? 1 : 0))
      .map((b) => b.id);
    const seen = await walk((cursor) => audit.billsOfContract(C.householdId, C.contractId, { limit: 15, cursor }), 15);
    expect(seen.map((b) => b.id)).toEqual(expected);
  });

  it('answers an unknown cursor with an empty page and refuses a contract of another household', async () => {
    const C = await contractFixture('PAG-BILL-UNK');
    await manyBills(C, 5);
    expect(await audit.billsOfContract(C.householdId, C.contractId, { limit: 2, cursor: newId() })).toEqual({
      items: [],
      nextCursor: null,
    });
    const other = await contractFixture('PAG-BILL-B');
    await expect(await refusalOf(audit.billsOfContract(other.householdId, C.contractId, { limit: 2 }))).toContain(
      'Contrato não encontrado.',
    );
  });

  it('a bill of another household used as cursor reveals nothing', async () => {
    const C = await contractFixture('PAG-BILL-ISO');
    const [foreignBill] = await manyBills(await contractFixture('PAG-BILL-ISO-B'), 3);
    await manyBills(C, 5);
    expect(await audit.billsOfContract(C.householdId, C.contractId, { limit: 2, cursor: foreignBill!.id })).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});

describe('invitations of the household are paged with a cursor (DE-12)', () => {
  async function manyInvites(householdId: string, total: number) {
    const rows = Array.from({ length: total }, (_, i) => ({
      id: newId(),
      householdId,
      tokenHash: randomBytes(32).toString('hex'),
      createdById: admin.userId,
      role: 'MEMBER',
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
      createdAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 4) * 60_000),
    }));
    await prisma.householdInvite.createMany({ data: rows });
    return rows;
  }

  it('lists more than 50 invitations exactly once, newest first', async () => {
    const H = await makeHousehold(prisma, 'PAG-INV');
    const rows = await manyInvites(H.householdId, 60);
    const actor = { userId: admin.userId, householdId: H.householdId };
    const expected = [...rows]
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || (y.id < x.id ? -1 : y.id > x.id ? 1 : 0))
      .map((r) => r.id);
    const seen = await walk((cursor) => invites.list(actor, { limit: 25, cursor }), 25);
    expect(seen.map((i) => i.id)).toEqual(expected);
  });

  it('another household gets nothing, even with a cursor of this household', async () => {
    const mine = await makeHousehold(prisma, 'PAG-INV-A');
    const [mineInvite] = await manyInvites(mine.householdId, 5);
    const other = await makeHousehold(prisma, 'PAG-INV-B');
    const actor = { userId: admin.userId, householdId: other.householdId };
    expect(await invites.list(actor, { limit: 2, cursor: mineInvite!.id })).toEqual({ items: [], nextCursor: null });
    expect(await invites.list(actor, { limit: 2, cursor: newId() })).toEqual({ items: [], nextCursor: null });
  });
});
