import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppRegistryService } from './app-registry.service';
import type { AppManifest } from './app-manifest';
import type { PrismaService } from '../prisma/prisma.service';
import type { InstanceService } from '../instance/instance.service';

const OWNER = { userId: 'user-owner', householdId: 'household-1' };
const MEMBER = { userId: 'user-member', householdId: 'household-1' };

const MANIFESTS: AppManifest[] = [
  { key: 'finance', dependsOn: [] },
  { key: 'mail', dependsOn: [] },
  { key: 'bills-mail', dependsOn: ['finance', 'mail'] },
];

type Row = { key: string; active: boolean };

function make(initial: Row[] = [], manifests: AppManifest[] = MANIFESTS) {
  const rows = new Map(initial.map((row) => [row.key, { ...row }]));
  const audit: Array<{ action: string; actorId: string; householdId: string; changes: unknown }> = [];
  const table = {
    findMany: vi.fn(() => Promise.resolve([...rows.values()])),
    findUnique: vi.fn(({ where }: { where: { key: string } }) => Promise.resolve(rows.get(where.key) ?? null)),
    upsert: vi.fn(({ where, update, create }: { where: { key: string }; update: { active: boolean }; create: Row }) => {
      const row = rows.get(where.key);
      if (row) row.active = update.active;
      else rows.set(create.key, { ...create });
      return Promise.resolve(rows.get(where.key));
    }),
  };
  const tx = {
    appInstallation: table,
    auditEvent: {
      create: vi.fn(({ data }: { data: { action: string; actorId: string; householdId: string; changes: unknown } }) => {
        audit.push(data);
        return Promise.resolve({});
      }),
    },
  };
  const prisma = { appInstallation: table, $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)) };
  const instance = { isAdmin: vi.fn((userId: string) => Promise.resolve(userId === OWNER.userId)) };
  const service = new AppRegistryService(prisma as unknown as PrismaService, instance as unknown as InstanceService, manifests);
  return { service, rows, audit, table };
}

describe('AppRegistryService: construction', () => {
  it('refuses to start with manifests that contradict each other', () => {
    expect(() => make([], [{ key: 'mail', dependsOn: ['mail'] }])).toThrow(/dependency cycle: mail -> mail/);
  });
});

describe('AppRegistryService.list', () => {
  it('shows every application of the release with its state, in manifest order', async () => {
    const { service } = make([
      { key: 'finance', active: true },
      { key: 'mail', active: false },
    ]);
    const view = await service.list(OWNER.userId);
    expect(view.apps).toEqual([
      { key: 'finance', status: 'active', dependsOn: [] },
      { key: 'mail', status: 'disabled', dependsOn: [] },
      { key: 'bills-mail', status: 'available', dependsOn: ['finance', 'mail'] },
    ]);
  });

  it('tells only the instance administrator that they may manage applications', async () => {
    const { service } = make();
    expect((await service.list(OWNER.userId)).canManage).toBe(true);
    expect((await service.list(MEMBER.userId)).canManage).toBe(false);
  });

  it('ignores a row whose application is no longer in the release', async () => {
    const { service } = make([{ key: 'retired-app', active: true }]);
    const view = await service.list(OWNER.userId);
    expect(view.apps.map((a) => a.key)).toEqual(['finance', 'mail', 'bills-mail']);
  });
});

describe('AppRegistryService.isActive', () => {
  it('is true only for an installed application that is switched on', async () => {
    const { service } = make([
      { key: 'finance', active: true },
      { key: 'mail', active: false },
    ]);
    expect(await service.isActive('finance')).toBe(true);
    expect(await service.isActive('mail')).toBe(false);
    expect(await service.isActive('bills-mail')).toBe(false);
  });
});

describe('AppRegistryService.install', () => {
  it('installs an available application and records who did it', async () => {
    const { service, rows, audit } = make();
    const view = await service.install(OWNER, 'finance');
    expect(rows.get('finance')).toEqual({ key: 'finance', active: true });
    expect(view.apps[0]).toEqual({ key: 'finance', status: 'active', dependsOn: [] });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'app.installed',
      actorId: OWNER.userId,
      householdId: OWNER.householdId,
      changes: { finance: { before: 'available', after: 'active' } },
    });
  });

  it('switches a disabled application back on, under a different action name', async () => {
    const { service, rows, audit } = make([{ key: 'mail', active: false }]);
    await service.install(OWNER, 'mail');
    expect(rows.get('mail')?.active).toBe(true);
    expect(audit[0]).toMatchObject({ action: 'app.activated', changes: { mail: { before: 'disabled', after: 'active' } } });
  });

  it('does nothing, and records nothing, when the application is already active', async () => {
    const { service, audit, table } = make([{ key: 'finance', active: true }]);
    await service.install(OWNER, 'finance');
    expect(table.upsert).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
  });

  it('refuses anyone who is not the instance administrator, before looking at the key', async () => {
    const { service, rows } = make();
    await expect(service.install(MEMBER, 'finance')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.install(MEMBER, 'no-such-app')).rejects.toMatchObject({ response: { messageCode: 'APP_ADMIN_ONLY' } });
    expect(rows.size).toBe(0);
  });

  it('refuses a key that is not in the release', async () => {
    const { service } = make();
    await expect(service.install(OWNER, 'no-such-app')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.install(OWNER, 'no-such-app')).rejects.toMatchObject({ response: { messageCode: 'APP_UNKNOWN' } });
  });

  it('refuses an application whose dependencies are not all active', async () => {
    const { service, rows } = make([{ key: 'finance', active: true }]);
    await expect(service.install(OWNER, 'bills-mail')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.install(OWNER, 'bills-mail')).rejects.toMatchObject({ response: { messageCode: 'APP_DEPENDENCY_NOT_ACTIVE' } });
    expect(rows.has('bills-mail')).toBe(false);
  });
});

describe('AppRegistryService.deactivate', () => {
  it('switches an active application off and keeps its row', async () => {
    const { service, rows, audit } = make([{ key: 'mail', active: true }]);
    const view = await service.deactivate(OWNER, 'mail');
    expect(rows.get('mail')).toEqual({ key: 'mail', active: false });
    expect(view.apps[1]?.status).toBe('disabled');
    expect(audit[0]).toMatchObject({ action: 'app.deactivated', changes: { mail: { before: 'active', after: 'disabled' } } });
  });

  it('does nothing, and records nothing, when the application is already disabled', async () => {
    const { service, audit, table } = make([{ key: 'mail', active: false }]);
    await service.deactivate(OWNER, 'mail');
    expect(table.upsert).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
  });

  it('refuses anyone who is not the instance administrator', async () => {
    const { service, rows } = make([{ key: 'mail', active: true }]);
    await expect(service.deactivate(MEMBER, 'mail')).rejects.toMatchObject({ response: { messageCode: 'APP_ADMIN_ONLY' } });
    expect(rows.get('mail')?.active).toBe(true);
  });

  it('refuses an application that was never installed', async () => {
    const { service } = make();
    await expect(service.deactivate(OWNER, 'mail')).rejects.toMatchObject({ response: { messageCode: 'APP_NOT_INSTALLED' } });
  });

  it('refuses an application that an active one depends on', async () => {
    const { service, rows } = make([
      { key: 'finance', active: true },
      { key: 'mail', active: true },
      { key: 'bills-mail', active: true },
    ]);
    await expect(service.deactivate(OWNER, 'finance')).rejects.toMatchObject({ response: { messageCode: 'APP_REQUIRED_BY_ACTIVE' } });
    expect(rows.get('finance')?.active).toBe(true);
  });

  it('refuses a key that is not in the release', async () => {
    const { service } = make();
    await expect(service.deactivate(OWNER, 'no-such-app')).rejects.toMatchObject({ response: { messageCode: 'APP_UNKNOWN' } });
  });
});
