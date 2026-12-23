import { ForbiddenException } from '@nestjs/common';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { CredentialThrottle } from '../auth/credential-throttle';
import { refusalMessage } from '../../shared/error-catalog';
import type { PrismaService } from '../prisma/prisma.service';
import { bootDecision, installationEvidence, INSTALLATION_MARKER, markInstallation } from './installation';
import { InstanceService } from './instance.service';

/**
 * BKP-010 (startup half), owner decision D6: a new installation may start on an
 * empty database; one that already had data and lost it must fail safely.
 */
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'home-erp-installation-'));
  vi.stubEnv('STORAGE_DIR', dir);
  vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-unit-tests-only-000');
  vi.stubEnv('DATABASE_URL', 'postgresql://dummy@localhost/db');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('what is kept outside the database', () => {
  it('a new files volume, even with the folder a file system adds, is no evidence', async () => {
    expect(await installationEvidence(dir)).toBe(false);
    mkdirSync(join(dir, 'lost+found'));
    expect(await installationEvidence(dir)).toBe(false);
  });

  it('a directory that does not exist yet is no evidence', async () => {
    expect(await installationEvidence(join(dir, 'not-created'))).toBe(false);
  });

  it('the mark is evidence, and writing it again changes nothing', async () => {
    await markInstallation(dir);
    await markInstallation(dir);
    expect(readdirSync(dir)).toEqual([INSTALLATION_MARKER]);
    expect(await installationEvidence(dir)).toBe(true);
  });

  it('any content is evidence: files, or what a restore left aside, from before the mark existed', async () => {
    mkdirSync(join(dir, '.pre-restore-20260101T000000Z'));
    expect(await installationEvidence(dir)).toBe(true);
  });

  it('when the volume cannot be read it does not answer «new»', async () => {
    writeFileSync(join(dir, 'file'), 'x');
    await expect(installationEvidence(join(dir, 'file'))).rejects.toThrow();
  });
});

describe('what the startup does', () => {
  it.each(['missing', 'blank', 'no-users'] as const)('new installation, database %s: starts', (state) => {
    expect(bootDecision(state, false)).toBe('start');
  });

  it.each(['missing', 'blank', 'no-users'] as const)('installation that had data, database %s: refuses', (state) => {
    expect(bootDecision(state, true)).toBe('refuse');
  });

  it.each([true, false])('a database with users starts and is recorded (evidence: %s)', (evidence) => {
    expect(bootDecision('has-users', evidence)).toBe('start-and-mark');
  });
});

describe('registration on an empty database, with the API already running', () => {
  const build = (users: number, registrationOpen = true) => {
    const prisma = {
      instanceSettings: { upsert: vi.fn(() => Promise.resolve({ registrationOpen, adminUserId: null })) },
      user: { count: vi.fn(() => Promise.resolve(users)) },
      $transaction: vi.fn(),
    };
    const instance = new InstanceService(prisma as unknown as PrismaService);
    const auth = new AuthService(prisma as unknown as PrismaService, instance, {} as never, new CredentialThrottle());
    return { instance, auth, prisma };
  };
  const input = { email: 'novo@exemplo.local', password: 'dummy-palavra-passe-longa', displayName: 'Novo' };

  it('in production, an installation that had data stays closed, before any hashing or writing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await markInstallation(dir);
    const { instance, auth, prisma } = build(0);
    expect(await instance.publicRegistrationOpen()).toBe(false);
    const error = await auth.register(input, '10.0.0.1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(refusalMessage(error as Error)).toMatch(/recuper/i);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('in production, an invitation left over in the emptied database does not get anyone in either', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await markInstallation(dir);
    const tx = {
      $executeRaw: vi.fn(() => Promise.resolve(1)),
      instanceSettings: { upsert: vi.fn(() => Promise.resolve({ registrationOpen: true, adminUserId: null })) },
      user: { count: vi.fn(() => Promise.resolve(0)), create: vi.fn() },
    };
    const prisma = {
      instanceSettings: tx.instanceSettings,
      user: tx.user,
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    const invites = {
      assertUsable: vi.fn(() => Promise.resolve({ succeeded: () => undefined, cancelled: () => undefined })),
      consume: vi.fn(),
    };
    const auth = new AuthService(prisma, new InstanceService(prisma), invites as never, new CredentialThrottle());
    const joined = vi.spyOn(auth as unknown as { joinByInvite: () => Promise<string> }, 'joinByInvite').mockResolvedValue('household');
    const error = await auth.register({ ...input, inviteToken: 'dummy-left-over-invite' }, '10.0.0.2').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(refusalMessage(error as Error)).toMatch(/recuper/i);
    expect(joined).not.toHaveBeenCalled();
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it('in production, a new installation is open for its first administrator', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await build(0, false).instance.publicRegistrationOpen()).toBe(true);
  });

  it('in production, a volume that cannot be read keeps it closed', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    writeFileSync(join(dir, 'file'), 'x');
    vi.stubEnv('STORAGE_DIR', join(dir, 'file'));
    expect(await build(0).instance.publicRegistrationOpen()).toBe(false);
  });

  it('in development a reset database is open again, as before', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    await markInstallation(dir);
    expect(await build(0).instance.publicRegistrationOpen()).toBe(true);
  });

  it('in production, the first registration of a new installation records it', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await build(0).instance.recordInstallation();
    expect(await installationEvidence(dir)).toBe(true);
  });

  it('with users nothing changes', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await markInstallation(dir);
    expect(await build(2, true).instance.publicRegistrationOpen()).toBe(true);
    expect(await build(2, false).instance.publicRegistrationOpen()).toBe(false);
  });
});
