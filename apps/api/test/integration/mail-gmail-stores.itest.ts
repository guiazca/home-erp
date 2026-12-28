/**
 * PostgreSQL stores of the Gmail connection flow (ADR-0055, points 3 and 9). Synthetic data only:
 * no provider call, fake tokens. Covers single-use pending state, encrypted-only token storage and
 * household isolation.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PrismaGmailTokenStore,
  PrismaPendingGmailAuthorizationStore,
} from '../../src/modules/mail/infrastructure/prisma-gmail-connection-stores';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

let t: TestApp;
let owner: Session;
let accountId: string;
let holderPersonId: string;
let householdId: string;
const OTHER_HOUSEHOLD = '99999999-9999-4999-8999-999999999999';

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Correio Conexao');
  const res = await t
    .http()
    .post('/api/v1/mail/accounts')
    .set('Cookie', owner.cookie)
    .send({ provider: 'GMAIL', label: 'Conta sintetica conexao', ownerVisible: false })
    .expect(201);
  accountId = res.body.id as string;
  const row = await t.prisma.mailAccount.findUniqueOrThrow({
    where: { id: accountId },
    select: { householdId: true, holderPersonId: true },
  });
  householdId = row.householdId;
  holderPersonId = row.holderPersonId;
});

afterAll(async () => {
  await t?.close();
});

const pendingInput = (state: string) => ({
  state,
  codeVerifier: 'v'.repeat(43),
  householdId,
  holderPersonId,
  accountId,
  expiresAt: new Date('2030-01-01T00:00:00Z'),
});

describe('PrismaPendingGmailAuthorizationStore (ADR-0055, point 3)', () => {
  it('saves, reads and deletes a pending authorization by its state', async () => {
    const store = new PrismaPendingGmailAuthorizationStore(t.prisma);

    await store.save(pendingInput('estado-ida-volta'));
    await expect(store.get('estado-ida-volta')).resolves.toEqual(pendingInput('estado-ida-volta'));

    await store.delete('estado-ida-volta');
    await expect(store.get('estado-ida-volta')).resolves.toBeNull();
  });

  it('returns null for an unknown state', async () => {
    const store = new PrismaPendingGmailAuthorizationStore(t.prisma);
    await expect(store.get('nao-existe')).resolves.toBeNull();
  });
});

describe('PrismaGmailTokenStore (ADR-0055, point 9)', () => {
  it('stores only the cipher texts it receives, for an account of its household', async () => {
    const store = new PrismaGmailTokenStore(t.prisma);
    const expiresAt = new Date('2030-01-01T01:00:00Z');

    await store.save(householdId, accountId, { accessCipher: 'cifra-acesso', refreshCipher: 'cifra-refresh', expiresAt });

    const row = await t.prisma.mailGmailToken.findUniqueOrThrow({ where: { accountId } });
    expect(row).toMatchObject({ householdId, accessCipher: 'cifra-acesso', refreshCipher: 'cifra-refresh', expiresAt });
  });

  it('replaces the tokens of the account on a new connection', async () => {
    const store = new PrismaGmailTokenStore(t.prisma);
    await store.save(householdId, accountId, {
      accessCipher: 'nova-acesso',
      refreshCipher: 'novo-refresh',
      expiresAt: new Date('2030-02-01T00:00:00Z'),
    });

    const rows = await t.prisma.mailGmailToken.findMany({ where: { accountId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.accessCipher).toBe('nova-acesso');
  });

  it('loads the tokens only for the household that owns the account', async () => {
    const store = new PrismaGmailTokenStore(t.prisma);
    await store.save(householdId, accountId, {
      accessCipher: 'carga-acesso',
      refreshCipher: 'carga-refresh',
      expiresAt: new Date('2030-03-01T00:00:00Z'),
    });

    await expect(store.load(householdId, accountId)).resolves.toMatchObject({
      accessCipher: 'carga-acesso',
      refreshCipher: 'carga-refresh',
    });
    await expect(store.load(OTHER_HOUSEHOLD, accountId)).resolves.toBeNull();
  });

  it('refuses to store tokens for an account of another household and writes nothing', async () => {
    const store = new PrismaGmailTokenStore(t.prisma);
    const before = await t.prisma.mailGmailToken.findUniqueOrThrow({ where: { accountId } });

    await expect(
      store.save(OTHER_HOUSEHOLD, accountId, { accessCipher: 'intruso', refreshCipher: 'intruso', expiresAt: new Date() }),
    ).rejects.toThrow();

    const after = await t.prisma.mailGmailToken.findUniqueOrThrow({ where: { accountId } });
    expect(after).toEqual(before);
  });
});

describe('disconnecting an account (ADR-0055, point 3)', () => {
  const tokens = { accessCipher: 'sobra-acesso', refreshCipher: 'sobra-refresh', expiresAt: new Date('2030-04-01T00:00:00Z') };

  it('erases the stored tokens and pending authorizations, and refuses new tokens afterwards', async () => {
    const store = new PrismaGmailTokenStore(t.prisma);
    await store.save(householdId, accountId, tokens);
    await new PrismaPendingGmailAuthorizationStore(t.prisma).save(pendingInput('estado-por-apagar'));

    await t.http().post(`/api/v1/mail/accounts/${accountId}/disconnect`).set('Cookie', owner.cookie).expect(200);

    expect(await t.prisma.mailGmailToken.count({ where: { accountId } })).toBe(0);
    expect(await t.prisma.mailPendingGmailAuthorization.count({ where: { accountId } })).toBe(0);

    await expect(store.save(householdId, accountId, tokens)).rejects.toThrow();
    expect(await t.prisma.mailGmailToken.count({ where: { accountId } })).toBe(0);
  });
});
