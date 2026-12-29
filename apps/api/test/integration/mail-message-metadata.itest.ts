/**
 * Stored message metadata for the mail sync job (ADR-0055, points 5 and 6). Synthetic data only:
 * no mailbox, no provider call. Covers repeated runs, isolation between households and that the
 * table holds metadata only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaMailSyncStore } from '../../src/modules/mail/infrastructure/prisma-mail-sync-store';
import type { MailMessageMetadata } from '../../src/modules/mail/domain/mail-classification';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

let t: TestApp;
let owner: Session;
let accountId: string;
let householdId: string;
let store: PrismaMailSyncStore;

const message = (id: string, overrides: Partial<MailMessageMetadata> = {}): MailMessageMetadata => ({
  providerMessageId: id,
  sender: 'loja@example.test',
  subject: 'Assunto sintético',
  receivedAt: new Date('2026-11-20T00:00:00Z'),
  sizeBytes: 2048,
  hasAttachments: false,
  attachmentBytes: 0,
  listUnsubscribe: null,
  ...overrides,
});

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Correio Sync');
  const res = await t
    .http()
    .post('/api/v1/mail/accounts')
    .set('Cookie', owner.cookie)
    .send({ provider: 'GMAIL', label: 'Conta sintetica sync', ownerVisible: false })
    .expect(201);
  accountId = res.body.id as string;
  const row = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId }, select: { householdId: true } });
  householdId = row.householdId;
  store = new PrismaMailSyncStore(t.prisma);
});

afterAll(async () => {
  await t?.close();
});

describe('PrismaMailSyncStore (ADR-0055, points 5 and 6)', () => {
  it('finds a connected account of its own household and nothing for another household', async () => {
    const own = await store.findAccount(householdId, accountId);
    expect(own).toEqual({ id: accountId, householdId, status: 'CONNECTED', provider: 'GMAIL' });

    const otherHousehold = '99999999-9999-4999-8999-999999999999';
    await expect(store.findAccount(otherHousehold, accountId)).resolves.toBeNull();
  });

  it('adds messages once however often a run repeats, and forgets only the ones named', async () => {
    await store.addMetadata(householdId, accountId, [message('m1'), message('m2')]);
    await store.addMetadata(householdId, accountId, [message('m2'), message('m3')]);
    expect((await store.listStoredIds(householdId, accountId)).sort()).toEqual(['m1', 'm2', 'm3']);
    await store.removeMetadata(householdId, accountId, ['m1']);

    const rows = await t.prisma.mailMessageMetadata.findMany({
      where: { householdId, accountId },
      orderBy: { providerMessageId: 'asc' },
    });
    expect(rows.map((r) => r.providerMessageId)).toEqual(['m2', 'm3']);
  });

  it('keeps large attachment totals exact beyond 32-bit integers', async () => {
    await store.addMetadata(householdId, accountId, [message('grande', { hasAttachments: true, attachmentBytes: 3_000_000_000 })]);

    const row = await t.prisma.mailMessageMetadata.findFirstOrThrow({ where: { accountId, providerMessageId: 'grande' } });
    expect(row.attachmentBytes).toBe(BigInt(3_000_000_000));
  });

  it('refuses to store metadata for an account of another household and writes nothing', async () => {
    const otherHousehold = '99999999-9999-4999-8999-999999999999';

    await expect(store.addMetadata(otherHousehold, accountId, [message('intruso')])).rejects.toThrow();

    const intruder = await t.prisma.mailMessageMetadata.findFirst({ where: { providerMessageId: 'intruso' } });
    expect(intruder).toBeNull();
  });

  it('keeps metadata only: no body or attachment content columns exist', async () => {
    const row = await t.prisma.mailMessageMetadata.findFirstOrThrow({ where: { accountId } });
    const keys = Object.keys(row);
    for (const forbidden of ['body', 'content', 'attachmentContent', 'html', 'text']) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('removes stored metadata when the account is deleted', async () => {
    const res = await t
      .http()
      .post('/api/v1/mail/accounts')
      .set('Cookie', owner.cookie)
      .send({ provider: 'GMAIL', label: 'Conta temporaria sync', ownerVisible: false })
      .expect(201);
    const temporaryId = res.body.id as string;
    await store.addMetadata(householdId, temporaryId, [message('temp-1')]);

    await t.prisma.mailAccount.delete({ where: { id: temporaryId } });

    expect(await t.prisma.mailMessageMetadata.count({ where: { accountId: temporaryId } })).toBe(0);
  });
});
