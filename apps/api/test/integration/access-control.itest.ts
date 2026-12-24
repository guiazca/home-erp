/** Access control (ADR-0020) against a real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { refusalOf } from './refusal-text';
import { BadRequestException, ForbiddenException, HttpException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../src/platform/prisma/prisma.service';
import { connect, makeHousehold } from './helpers';
import { AuthService } from '../../src/platform/auth/auth.service';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { MembersService } from '../../src/platform/auth/members.service';
import { PasswordService } from '../../src/platform/auth/password.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { hashResetToken, issueResetToken } from '../../src/platform/auth/password-reset';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { PeopleService } from '../../src/platform/people/people.service';
import { ProfileService } from '../../src/platform/people/profile.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const instance = new InstanceService(prisma);
const people = new PeopleService(prisma);
const profile = new ProfileService(prisma);

/** A fresh throttle for each use, so that tests do not block one another. */
function services() {
  const throttle = new CredentialThrottle();
  const invites = new InvitesService(prisma, instance, throttle);
  return {
    invites,
    auth: new AuthService(prisma, instance, invites, throttle),
    members: new MembersService(prisma, instance),
    passwords: new PasswordService(prisma, instance, throttle),
  };
}
const { invites, auth, members } = services();

const PASSWORD = 'dummy-palavra-passe-de-teste';
const NEW_PASSWORD = 'dummy-outra-palavra-passe-nova';
const email = (label: string) => `${label}-${newId().slice(-12)}@exemplo.local`;
let admin: { userId: string; householdId: string };

beforeAll(async () => {
  await prisma.$connect();
  await instance.settings();
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
  admin = await auth.register({ email: email('adm'), password: PASSWORD, displayName: 'Pessoa Admin' });
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId, registrationOpen: false } });
});
afterAll(async () => {
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true, adminUserId: null } });
  await prisma.$disconnect();
});

/** Invites someone into the administrator's household and logs them in. */
async function guest(role?: 'MEMBER' | 'VIEWER') {
  const s = services();
  const { token } = await s.invites.create(admin, role ? { role } : {});
  const address = email('guest');
  const { userId } = await s.auth.register({
    email: address,
    password: PASSWORD,
    displayName: `Convidado ${newId().slice(-8)}`,
    inviteToken: token,
  });
  const membership = await prisma.householdMembership.findFirstOrThrow({ where: { userId, householdId: admin.householdId } });
  const login = (password = PASSWORD) => services().auth.login(address, password, { ipAddress: '10.0.0.1' });
  const session = await login();
  const alive = async (token = session.token) => (await s.auth.validateSession(token)) !== null;
  return { userId, membershipId: membership.id, personId: membership.personId!, email: address, session, login, alive };
}

/** The real database, with a pause right after a recovery link is written, before its transaction commits. */
function pausedAfterLinkWritten(hold: () => Promise<void>): PrismaService {
  const wrap = (tx: Prisma.TransactionClient) =>
    new Proxy(tx, {
      get: (target, key) => {
        if (key !== 'passwordResetToken') return Reflect.get(target, key) as unknown;
        return new Proxy(target.passwordResetToken, {
          get: (delegate, method) => {
            if (method !== 'create') {
              const value: unknown = Reflect.get(delegate, method);
              return typeof value === 'function' ? value.bind(delegate) : value;
            }
            return async (args: Prisma.PasswordResetTokenCreateArgs) => {
              const row = await delegate.create(args);
              await hold();
              return row;
            };
          },
        });
      },
    });
  return {
    $transaction: <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction((tx) => work(wrap(tx))),
  } as unknown as PrismaService;
}

/** 'settled' when the work finishes; 'blocked' when it waits on a row lock on the given table. */
async function settledOrBlocked(work: Promise<unknown>, table: string): Promise<'settled' | 'blocked'> {
  let settled = false;
  work.then(
    () => (settled = true),
    () => (settled = true),
  );
  for (let i = 0; i < 500; i++) {
    if (settled) return 'settled';
    const rows = await prisma.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND query ILIKE ${`%${table}%`} AND query ILIKE '%FOR UPDATE%'`;
    if ((rows[0]?.waiting ?? 0) > 0) return 'blocked';
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('a operação não concluiu nem ficou bloqueada');
}

/** The real database, with a pause before `user.update` inside a transaction. */
function pausedBeforeUserUpdate(hold: () => Promise<void>): PrismaService {
  const wrap = (tx: Prisma.TransactionClient) =>
    new Proxy(tx, {
      get: (target, key) =>
        key === 'user'
          ? { update: async (args: Prisma.UserUpdateArgs) => (await hold(), target.user.update(args)) }
          : (Reflect.get(target, key) as unknown),
    });
  return {
    passwordResetToken: prisma.passwordResetToken,
    $transaction: <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction((tx) => work(wrap(tx))),
  } as unknown as PrismaService;
}

describe('roles (decision R1-B)', () => {
  it('an invitation gives full access by default, or read only, and the session carries it', async () => {
    const [full, reader] = [await guest(), await guest('VIEWER')];
    expect([full.session.context.role, reader.session.context.role]).toEqual(['MEMBER', 'VIEWER']);
    expect((await invites.list(admin)).items.map((i) => i.role)).toContain('VIEWER');
  });

  it('the administrator changes it later and it applies to the next request, without a new login', async () => {
    const g = await guest();
    await members.setRole(admin, g.membershipId, 'VIEWER');
    expect((await auth.validateSession(g.session.token))!.role).toBe('VIEWER');
    await members.setRole(admin, g.membershipId, 'MEMBER');
    expect((await auth.validateSession(g.session.token))!.role).toBe('MEMBER');
    const log = await prisma.auditEvent.findMany({
      where: { householdId: admin.householdId, entityId: g.membershipId },
      orderBy: { id: 'asc' },
    });
    expect(log.map((e) => [e.action, e.reason])).toEqual([
      ['member.role_changed', 'MEMBER → VIEWER'],
      ['member.role_changed', 'VIEWER → MEMBER'],
    ]);
  });

  it('only the administrator manages access, never their own, and never across households', async () => {
    const g = await guest();
    const other = await guest();
    const asGuest = { userId: g.userId, householdId: admin.householdId };
    for (const call of [
      () => members.list(asGuest),
      () => members.setRole(asGuest, other.membershipId, 'VIEWER'),
      () => members.revoke(asGuest, other.membershipId),
      () => members.restore(asGuest, other.membershipId),
      () => services().passwords.issue(asGuest, other.membershipId),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(ForbiddenException);
    }
    const own = await prisma.householdMembership.findFirstOrThrow({ where: { userId: admin.userId } });
    await expect(await refusalOf(members.setRole(admin, own.id, 'VIEWER'))).toMatch(/administrador da instância/);
    await expect(await refusalOf(members.revoke(admin, own.id))).toMatch(/administrador da instância/);

    const away = await makeHousehold(prisma, 'ACC-AWAY');
    const stranger = newId();
    await prisma.user.create({ data: { id: stranger, email: email('away'), passwordHash: 'x', displayName: 'Alheio' } });
    const foreign = (
      await prisma.householdMembership.create({ data: { id: newId(), householdId: away.householdId, userId: stranger, role: 'OWNER' } })
    ).id;
    await expect(members.revoke(admin, foreign)).rejects.toBeInstanceOf(NotFoundException);
    await expect(members.setRole(admin, foreign, 'VIEWER')).rejects.toBeInstanceOf(NotFoundException);
    await expect(services().passwords.issue(admin, foreign)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('a read-only user keeps their preferences but cannot rename the person in the records', async () => {
    const g = await guest('VIEWER');
    const current = (await profile.get(g.userId, admin.householdId)).user.displayName;
    await profile.update(g.userId, admin.householdId, { displayName: current, preferences: { startPage: '/relatorio' } });
    await expect(profile.update(g.userId, admin.householdId, { displayName: 'Outro Nome' })).rejects.toBeInstanceOf(ForbiddenException);
    expect((await profile.get(g.userId, admin.householdId)).preferences.startPage).toBe('/relatorio');
  });
});

describe('withdrawing access (decision R2-A)', () => {
  it('ends the sessions at once, refuses new logins, and keeps the person and their history', async () => {
    const g = await guest();
    const second = await g.login();
    const account = (
      await accounts.create(admin.householdId, {
        name: `Conta ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        holderPersonId: g.personId,
      })
    ).id;
    await prisma.auditEvent.create({
      data: {
        id: newId(),
        householdId: admin.householdId,
        actorType: 'HUMAN',
        actorId: g.userId,
        action: 'dummy.did_something',
        entityType: 'Test',
        entityId: account,
      },
    });

    expect(await members.revoke(admin, g.membershipId, 'deixou de ajudar')).toMatchObject({ sessionsEnded: 2 });
    expect([await g.alive(), await g.alive(second.token)]).toEqual([false, false]);
    await expect(g.login()).rejects.toBeInstanceOf(UnauthorizedException);

    expect((await prisma.user.findUniqueOrThrow({ where: { id: g.userId } })).isActive).toBe(true);
    const person = (await people.list(admin.householdId)).find((p) => p.id === g.personId)!;
    expect([person.hasLogin, person.accessRevoked, person.role]).toEqual([false, true, null]);
    expect((await prisma.financialAccount.findUniqueOrThrow({ where: { id: account } })).holderPersonId).toBe(g.personId);
    expect(
      await prisma.auditEvent.count({ where: { householdId: admin.householdId, actorId: g.userId, action: 'dummy.did_something' } }),
    ).toBe(1);
    await expect(await refusalOf(members.revoke(admin, g.membershipId))).toMatch(/já foi retirado/);
    await expect(await refusalOf(invites.create(admin, { personId: g.personId }))).toMatch(/restaure-o/);
  });

  it('restoring allows a new login but never revives the old sessions', async () => {
    const g = await guest('VIEWER');
    await members.revoke(admin, g.membershipId);
    await members.restore(admin, g.membershipId);
    expect(await g.alive()).toBe(false);
    expect((await g.login()).context).toMatchObject({ householdId: admin.householdId, role: 'VIEWER' });
    await expect(await refusalOf(members.restore(admin, g.membershipId))).toMatch(/já tem acesso/);
  });

  it('does not touch another household of the same user', async () => {
    // The other household is the older membership: it is the one in use.
    const away = await makeHousehold(prisma, 'ACC-OTHER');
    const g = await guest();
    const elsewhere = newId();
    await prisma.householdMembership.create({
      data: { id: elsewhere, householdId: away.householdId, userId: g.userId, role: 'OWNER', createdAt: new Date('2020-01-01') },
    });
    const there = await g.login();
    expect(there.context.householdId).toBe(away.householdId);

    expect(await members.revoke(admin, g.membershipId)).toMatchObject({ sessionsEnded: 0 });
    expect((await auth.validateSession(there.token))!.householdId).toBe(away.householdId);
    expect((await g.login()).context.householdId).toBe(away.householdId);
    expect((await prisma.householdMembership.findUniqueOrThrow({ where: { id: elsewhere } })).revokedAt).toBeNull();
  });

  it('when the revoked household was the one in use, the session never slides into the other', async () => {
    const g = await guest();
    const away = await makeHousehold(prisma, 'ACC-LATER');
    await prisma.householdMembership.create({ data: { id: newId(), householdId: away.householdId, userId: g.userId, role: 'OWNER' } });
    await members.revoke(admin, g.membershipId);
    expect(await g.alive()).toBe(false);
    expect((await g.login()).context.householdId).toBe(away.householdId);
  });

  it('two simultaneous revocations: one wins', async () => {
    const g = await guest();
    const results = await Promise.allSettled([members.revoke(admin, g.membershipId), members.revoke(admin, g.membershipId)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.auditEvent.count({ where: { entityId: g.membershipId, action: 'member.access_revoked' } })).toBe(1);
  });
});

describe('changing and recovering passwords (decision R3)', () => {
  it('changing needs the current one and ends the other sessions, not this one', async () => {
    const g = await guest('VIEWER');
    const other = await g.login();
    const { passwords } = services();
    const actor = { userId: g.userId, householdId: admin.householdId, sessionId: g.session.context.sessionId };
    await expect(await refusalOf(passwords.change(actor, { currentPassword: 'dummy-errada-errada', newPassword: NEW_PASSWORD }))).toMatch(
      /atual não está correta/,
    );
    await expect(passwords.change(actor, { currentPassword: PASSWORD, newPassword: 'curta' })).rejects.toBeInstanceOf(BadRequestException);
    const changed = await passwords.change(actor, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.otherSessionsEnded).toBe(1);
    // This session lives on under a new token.
    expect([await g.alive(changed.token), await g.alive(other.token)]).toEqual([true, false]);
    await expect(g.login(PASSWORD)).rejects.toBeInstanceOf(UnauthorizedException);
    await g.login(NEW_PASSWORD);
  });

  it('guessing the current password is limited, also in parallel', async () => {
    const g = await guest();
    const { passwords } = services();
    const actor = { userId: g.userId, householdId: admin.householdId, sessionId: g.session.context.sessionId };
    const results = await Promise.allSettled(
      Array.from({ length: 40 }, () =>
        passwords.change(actor, { currentPassword: 'dummy-errada-errada', newPassword: NEW_PASSWORD }, '10.0.0.9'),
      ),
    );
    const status = results.map((r) => (r.status === 'rejected' ? (r.reason as HttpException).getStatus() : 200));
    expect([status.filter((s) => s === 403).length, status.filter((s) => s === 429).length]).toEqual([8, 32]);
  });

  it('a recovery link works once, ends every session and leaves only the hash stored', async () => {
    const g = await guest();
    const { passwords } = services();
    const { token, expiresAt } = await passwords.issue(admin, g.membershipId);
    const row = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: g.userId } });
    expect(row.tokenHash).toBe(hashResetToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const minutes = (new Date(expiresAt).getTime() - Date.now()) / 60_000;
    expect([minutes > 59, minutes <= 60]).toEqual([true, true]);

    await passwords.reset(token, NEW_PASSWORD, '10.0.0.2');
    expect(await g.alive()).toBe(false);
    await g.login(NEW_PASSWORD);
    await expect(passwords.reset(token, 'dummy-terceira-palavra-passe', '10.0.0.2')).rejects.toBeInstanceOf(NotFoundException);
    const actions = (await prisma.auditEvent.findMany({ where: { entityId: g.userId }, orderBy: { id: 'asc' } })).map((e) => e.action);
    expect(actions).toEqual(['password.reset_issued', 'password.reset']);
    expect(JSON.stringify(await prisma.auditEvent.findMany({ where: { entityId: g.userId } }))).not.toContain(token);
  });

  it('simultaneous uses of one link: exactly one sets the password', async () => {
    for (let round = 0; round < 3; round++) {
      const g = await guest();
      const { passwords } = services();
      const { token } = await passwords.issue(admin, g.membershipId);
      const results = await Promise.allSettled(
        [1, 2, 3, 4].map((n) => passwords.reset(token, `dummy-palavra-passe-numero-${n}`, `10.1.0.${n}`)),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const winner = results.findIndex((r) => r.status === 'fulfilled') + 1;
      await g.login(`dummy-palavra-passe-numero-${winner}`);
    }
  });

  // QA-001 CON-010: "a new one cancels the earlier ones" also when they are issued together.
  it('links issued at the same moment leave exactly one that works', async () => {
    const validPerRound: number[] = [];
    for (let round = 0; round < 12; round++) {
      const g = await guest();
      const fromServer = () =>
        prisma.$transaction((tx) => issueResetToken(tx, { userId: g.userId, householdId: admin.householdId, createdById: null }));
      const fromScreen = () => services().passwords.issue(admin, g.membershipId);
      // Two clicks, several, and the screen against the server command line.
      const calls = [[fromScreen, fromScreen], Array.from({ length: 6 }, () => fromScreen), [fromScreen, fromServer]][round % 3]!;
      const issued = await Promise.all(calls.map((call) => call()));

      // Read independently of the code under test.
      validPerRound.push(
        await prisma.passwordResetToken.count({
          where: { userId: g.userId, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        }),
      );
      // Every issue is still audited, and through the public route one link works.
      expect(await prisma.auditEvent.count({ where: { entityId: g.userId, action: 'password.reset_issued' } })).toBe(calls.length);
      let worked = 0;
      for (const [index, link] of issued.entries()) {
        try {
          await services().passwords.reset(link.token, NEW_PASSWORD, `10.4.${round}.${index}`);
          worked++;
        } catch (error) {
          expect(error).toBeInstanceOf(NotFoundException);
        }
      }
      // A first reset cancels the others, so the count above is what proves the rule.
      expect(worked).toBe(1);
    }
    expect(validPerRound).toEqual(Array.from({ length: 12 }, () => 1));
  }, 120_000);

  it('a new link issued while the previous one is being used: both finish, the new one stays valid', async () => {
    const g = await guest();
    const previous = await services().passwords.issue(admin, g.membershipId);
    // Hold the use of the link between its two writes (the link first, the user
    // after) and issue meanwhile: a lock taken in the opposite order deadlocks here.
    let linkTaken!: () => void;
    const taken = new Promise<void>((resolve) => (linkTaken = resolve));
    const paused = pausedBeforeUserUpdate(async () => {
      linkTaken();
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    const results = await Promise.allSettled([
      new PasswordService(paused, instance, new CredentialThrottle()).reset(previous.token, NEW_PASSWORD, '10.5.0.1'),
      taken.then(() => services().passwords.issue(admin, g.membershipId)),
    ]);
    expect(results.map((r) => (r.status === 'rejected' ? String(r.reason) : r.status))).toEqual(['fulfilled', 'fulfilled']);
    const [, issued] = results as [unknown, PromiseFulfilledResult<{ token: string }>];
    await services().passwords.reset(issued.value.token, 'dummy-terceira-palavra-passe', '10.5.0.2');
  });

  it('expired, replaced and unknown links are refused, and guesses are limited', async () => {
    const g = await guest();
    const { passwords } = services();
    const old = await passwords.issue(admin, g.membershipId);
    const fresh = await passwords.issue(admin, g.membershipId);
    await expect(passwords.reset(old.token, NEW_PASSWORD, '10.2.0.1')).rejects.toBeInstanceOf(NotFoundException);
    await prisma.passwordResetToken.updateMany({
      where: { tokenHash: hashResetToken(fresh.token) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(passwords.reset(fresh.token, NEW_PASSWORD, '10.2.0.1')).rejects.toBeInstanceOf(NotFoundException);
    const guesses = await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) => passwords.reset(`${'x'.repeat(40)}${i}`, NEW_PASSWORD, '10.2.0.2')),
    );
    expect(guesses.filter((r) => r.status === 'rejected' && (r.reason as HttpException).getStatus() === 404)).toHaveLength(8);
    await g.login(PASSWORD);
  });

  it('is refused for oneself, for revoked access and for someone who also belongs elsewhere', async () => {
    const { passwords } = services();
    const own = await prisma.householdMembership.findFirstOrThrow({ where: { userId: admin.userId } });
    await expect(await refusalOf(passwords.issue(admin, own.id))).toMatch(/perfil/);

    const revoked = await guest();
    const before = await passwords.issue(admin, revoked.membershipId);
    await members.revoke(admin, revoked.membershipId);
    await expect(passwords.reset(before.token, NEW_PASSWORD, '10.3.0.1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(await refusalOf(passwords.issue(admin, revoked.membershipId))).toMatch(/foi retirado/);

    const shared = await guest();
    const away = await makeHousehold(prisma, 'ACC-SHARED');
    await prisma.householdMembership.create({ data: { id: newId(), householdId: away.householdId, userId: shared.userId, role: 'OWNER' } });
    await expect(await refusalOf(passwords.issue(admin, shared.membershipId))).toMatch(/outro agregado/);
    await expect(
      services().passwords.issue({ userId: shared.userId, householdId: away.householdId }, shared.membershipId),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('the server command line path creates the same single-use link, audited as the system', async () => {
    const { passwords } = services();
    const { token } = await prisma.$transaction((tx) =>
      issueResetToken(tx, { userId: admin.userId, householdId: admin.householdId, createdById: null }),
    );
    await passwords.reset(token, PASSWORD, '127.0.0.1');
    const issued = await prisma.auditEvent.findFirstOrThrow({ where: { entityId: admin.userId, action: 'password.reset_issued' } });
    expect([issued.actorType, issued.actorId]).toEqual(['SYSTEM', null]);
  });

  // CON-019 (#186): a link issued while the access is being withdrawn must not survive the withdrawal.
  it('a link issued while the access is being withdrawn does not survive the withdrawal', async () => {
    const g = await guest();
    let linkWritten!: () => void;
    const written = new Promise<void>((resolve) => (linkWritten = resolve));
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    // The issue stops after writing its link and before committing it.
    const paused = pausedAfterLinkWritten(async () => {
      linkWritten();
      await released;
    });
    const issuing = new PasswordService(paused, instance, new CredentialThrottle()).issue(admin, g.membershipId);
    await written;
    const revoking = members.revoke(admin, g.membershipId);
    // The withdrawal must wait for the issue (same row lock order), never run past its uncommitted link.
    const order = await settledOrBlocked(revoking, 'household_memberships');
    release();
    const [issued, revoked] = await Promise.allSettled([issuing, revoking]);

    expect(revoked.status).toBe('fulfilled');
    expect(issued.status).toBe('fulfilled');
    expect(
      await prisma.passwordResetToken.count({
        where: { userId: g.userId, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      }),
    ).toBe(0);
    await expect(
      services().passwords.reset((issued as PromiseFulfilledResult<{ token: string }>).value.token, NEW_PASSWORD, '10.6.0.1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    // The lock order that makes it so: the withdrawal waits for the issue.
    expect(order).toBe('blocked');
  });

  // CON-019 (#186): issue, withdrawal and use of a link at once: no deadlock, no live link after the withdrawal.
  it('issue, withdrawal and use of a link at the same moment: no deadlock, and no live link afterwards', async () => {
    for (let round = 0; round < 8; round++) {
      const g = await guest();
      const earlier = await services().passwords.issue(admin, g.membershipId);
      const outcomes = await Promise.allSettled([
        services().passwords.issue(admin, g.membershipId),
        members.revoke(admin, g.membershipId),
        services().passwords.reset(earlier.token, NEW_PASSWORD, `10.7.${round}.1`),
      ]);
      // A refusal is a business answer; any other error would be a database failure, such as a deadlock.
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected') expect(outcome.reason).toBeInstanceOf(HttpException);
      }
      expect(outcomes[1].status).toBe('fulfilled');
      expect(
        await prisma.passwordResetToken.count({
          where: { userId: g.userId, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        }),
      ).toBe(0);
    }
  }, 120_000);
});

describe('audit of 26/11: sessions and the household records', () => {
  it('a login racing a password change never leaves a session of the old password alive', async () => {
    for (let round = 0; round < 8; round++) {
      const g = await guest();
      const actor = { userId: g.userId, householdId: admin.householdId, sessionId: g.session.context.sessionId };
      const [logins] = await Promise.all([
        Promise.allSettled(Array.from({ length: 4 }, () => g.login())),
        services().passwords.change(actor, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
      ]);
      for (const result of logins) {
        if (result.status === 'fulfilled') expect(await g.alive(result.value.token)).toBe(false);
        else expect(result.reason).toBeInstanceOf(UnauthorizedException);
      }
    }
  }, 60_000);

  it('changing the password rotates the current session: a copy of the old cookie stops working', async () => {
    const g = await guest();
    const result = await services().passwords.change(
      { userId: g.userId, householdId: admin.householdId, sessionId: g.session.context.sessionId },
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    );
    expect(await g.alive(g.session.token)).toBe(false);
    expect(await g.alive(result.token)).toBe(true);
  });

  it('saving preferences with the unchanged name never renames the household person', async () => {
    const g = await guest('VIEWER');
    await prisma.person.update({ where: { id: g.personId }, data: { displayName: 'Como a casa lhe chama' } });
    const { displayName } = await prisma.user.findUniqueOrThrow({ where: { id: g.userId } });
    await profile.update(g.userId, admin.householdId, { displayName, preferences: { startPage: '/calendario' } });
    expect((await prisma.person.findUniqueOrThrow({ where: { id: g.personId } })).displayName).toBe('Como a casa lhe chama');
  });
});
