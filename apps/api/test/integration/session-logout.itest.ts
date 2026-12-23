/** Ending a session (SEC-005, #188) against a real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { refusalText } from './refusal-text';
import { ServiceUnavailableException } from '@nestjs/common';
import { connect } from './helpers';
import { AuthService } from '../../src/platform/auth/auth.service';
import { AuthController } from '../../src/platform/auth/auth.controller';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const instance = new InstanceService(prisma);
const throttle = new CredentialThrottle();
const auth = new AuthService(prisma, instance, new InvitesService(prisma, instance, throttle), throttle);
const PASSWORD = 'dummy-palavra-passe-de-teste';
const address = `logout-${newId().slice(-12)}@exemplo.local`;

beforeAll(async () => {
  await prisma.$connect();
  await instance.settings();
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
  await auth.register({ email: address, password: PASSWORD, displayName: 'Pessoa Sintética' });
});
afterAll(async () => {
  await restoreSessionRevocation();
  await prisma.$disconnect();
});

/** A real login: a new session in the database, with its cookie value. */
async function newSession(ip: string) {
  return auth.login(address, PASSWORD, { ipAddress: ip, userAgent: 'itest' });
}

/** Makes every write that ends a session fail inside the database, as a real write failure would. */
async function failSessionRevocation() {
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION itest_refuse_session_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'falha simulada na escrita' USING ERRCODE = 'XX000'; END $$`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER itest_refuse_session_revoke BEFORE UPDATE OF "revokedAt" ON core.sessions
    FOR EACH ROW EXECUTE FUNCTION itest_refuse_session_revoke()`);
}

async function restoreSessionRevocation() {
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS itest_refuse_session_revoke ON core.sessions`);
  await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS itest_refuse_session_revoke()`);
}

describe('ending a session (SEC-005)', () => {
  it('a failed revocation is never answered as a logout, and the session stays open', async () => {
    const session = await newSession('10.8.0.1');
    await failSessionRevocation();
    let failure: unknown = null;
    try {
      await auth.logout(session.context.sessionId).catch((error: unknown) => (failure = error));
    } finally {
      await restoreSessionRevocation();
    }
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    // Generic: no database detail reaches the client.
    expect(refusalText(failure)).toBe('Não foi possível terminar a sessão. Tente novamente.');
    expect(await auth.validateSession(session.token)).not.toBeNull();
  });

  it('the endpoint keeps the cookie when the revocation fails', async () => {
    const session = await newSession('10.8.0.2');
    const controller = new AuthController(auth, prisma, {} as never);
    const response = { clearCookie: vi.fn() };
    await failSessionRevocation();
    try {
      await expect(controller.logout({ sessionId: session.context.sessionId } as never, response as never)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    } finally {
      await restoreSessionRevocation();
    }
    expect(response.clearCookie).not.toHaveBeenCalled();
  });

  it('a retry after the failure ends the session, and a copy of its cookie stops working', async () => {
    const session = await newSession('10.8.0.3');
    await failSessionRevocation();
    try {
      await auth.logout(session.context.sessionId).catch(() => undefined);
    } finally {
      await restoreSessionRevocation();
    }
    await expect(auth.logout(session.context.sessionId)).resolves.toBeUndefined();
    expect(await auth.validateSession(session.token)).toBeNull();
  });

  it('an ordinary logout ends that session only and leaves the others open', async () => {
    const first = await newSession('10.8.0.4');
    const second = await newSession('10.8.0.5');
    await auth.logout(first.context.sessionId);
    expect(await auth.validateSession(first.token)).toBeNull();
    expect(await auth.validateSession(second.token)).not.toBeNull();
  });
});
