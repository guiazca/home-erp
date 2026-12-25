import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { refusalMessage } from '../../shared/error-catalog';
import { CredentialThrottle } from './credential-throttle';
import { InstanceService } from '../instance/instance.service';
import type { PrismaService } from '../prisma/prisma.service';

beforeAll(() => {
  vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-unit-tests-only-000');
  vi.stubEnv('DATABASE_URL', 'postgresql://dummy@localhost/db');
});

/**
 * Cadastro controlado: o primeiro utilizador é o administrador da instância
 * (atribuído sob um lock de transação), e depois de fechado ninguém se regista.
 */
function build(opts: { users: number; registrationOpen: boolean; emailTaken?: boolean }, throttle = new CredentialThrottle()) {
  const order: string[] = [];
  const tx = {
    $executeRaw: vi.fn((..._a: unknown[]) => {
      order.push('lock');
      return Promise.resolve(1);
    }),
    instanceSettings: {
      upsert: vi.fn(() => Promise.resolve({ registrationOpen: opts.registrationOpen, adminUserId: opts.users === 0 ? null : 'admin' })),
      update: vi.fn((_a: unknown) => Promise.resolve({})),
    },
    user: {
      count: vi.fn(() => {
        order.push('count');
        return Promise.resolve(opts.users);
      }),
      findUnique: vi.fn(() => Promise.resolve(opts.emailTaken ? { id: 'x' } : null)),
      create: vi.fn((_a: unknown) => {
        order.push('create');
        return Promise.resolve({});
      }),
    },
    household: { create: vi.fn(() => Promise.resolve({})) },
    householdMembership: { create: vi.fn(() => Promise.resolve({})) },
    person: { create: vi.fn(() => Promise.resolve({})) },
    category: { create: vi.fn(() => Promise.resolve({})) },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  // The cheap check before hashing reads outside the transaction.
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    user: { count: () => Promise.resolve(opts.users) },
    instanceSettings: tx.instanceSettings,
  } as unknown as PrismaService;
  const instance = new InstanceService(prisma);
  return { service: new AuthService(prisma, instance, {} as never, throttle), tx, order };
}
const input = { email: 'novo@exemplo.local', password: 'dummy-palavra-passe-longa', displayName: 'Novo' };

describe('AuthService.register com cadastro controlado', () => {
  it('o primeiro utilizador é o administrador da instância e o lock vem antes de qualquer leitura/escrita', async () => {
    const { service, tx, order } = build({ users: 0, registrationOpen: false });
    const r = await service.register(input);
    expect(order.slice(0, 3)).toEqual(['lock', 'count', 'create']);
    expect(tx.instanceSettings.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { adminUserId: r.userId } });
  });

  it('aberto: um utilizador seguinte regista-se e NÃO muda o administrador', async () => {
    const { service, tx } = build({ users: 1, registrationOpen: true });
    await service.register(input);
    expect(tx.user.create).toHaveBeenCalledOnce();
    expect(tx.instanceSettings.update).not.toHaveBeenCalled();
  });

  it('fechado: recusado (403) sem criar utilizador, household nem categorias', async () => {
    const { service, tx } = build({ users: 1, registrationOpen: false });
    await expect(service.register(input)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.household.create).not.toHaveBeenCalled();
    expect(tx.category.create).not.toHaveBeenCalled();
  });

  it('a mensagem de recusa não revela quem é o administrador', async () => {
    const { service } = build({ users: 1, registrationOpen: false });
    const e = (await service.register(input).catch((x: unknown) => x)) as Error;
    // The text the client gets (refusalMessage), not e.message: with a messageCode body, e.message is only "Forbidden Exception".
    const text = refusalMessage(e);
    expect(text).toMatch(/fechado/);
    expect(text).not.toMatch(/admin-|@/);
  });

  it('email repetido: recusa genérica, sem revelar que a conta existe (D-02, ADR-0009)', async () => {
    const { service, tx } = build({ users: 1, registrationOpen: true, emailTaken: true });
    const error = (await service.register(input).catch((e: unknown) => e)) as { getResponse(): unknown; constructor: { name: string } };
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error).not.toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toEqual({ messageCode: 'AUTH_REGISTRATION_FAILED' });
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it('palavra-passe curta recusada antes de tocar na base', async () => {
    const { service, tx } = build({ users: 0, registrationOpen: true });
    await expect(service.register({ ...input, password: 'curta' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('palavra-passe curta: 400 com o mesmo código da troca de palavra-passe (senior review, 02 L2-05)', async () => {
    const { service } = build({ users: 0, registrationOpen: true });
    const error = await service.register({ ...input, password: 'curta' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      messageCode: 'AUTH_PASSWORD_TOO_SHORT',
      messageParams: { min: 12 },
    });
  });
});

describe('InstanceService', () => {
  const make = (adminUserId: string | null, users = 3) => {
    const tx = {
      instanceSettings: { update: vi.fn(() => Promise.resolve({})) },
      auditEvent: { create: vi.fn((_a: unknown) => Promise.resolve({})) },
    };
    const prisma = {
      instanceSettings: { upsert: vi.fn(() => Promise.resolve({ registrationOpen: true, adminUserId })) },
      user: { count: vi.fn(() => Promise.resolve(users)) },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    };
    return { service: new InstanceService(prisma as unknown as PrismaService), tx };
  };

  it('só o administrador da instância altera o cadastro; outro utilizador (mesmo OWNER do seu household) leva 403', async () => {
    const { service, tx } = make('admin');
    await expect(service.setRegistration({ userId: 'outro', householdId: 'h' }, false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.instanceSettings.update).not.toHaveBeenCalled();
    await service.setRegistration({ userId: 'admin', householdId: 'h' }, false);
    expect(tx.instanceSettings.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { registrationOpen: false } });
    expect(tx.auditEvent.create.mock.calls[0]![0]).toMatchObject({ data: { action: 'instance.registration_closed' } });
  });

  it('sem administrador definido ninguém é administrador', async () => {
    const { service } = make(null);
    expect(await service.isAdmin('qualquer')).toBe(false);
  });

  it('o estado público é «aberto» numa instância sem utilizadores, mesmo com o cadastro fechado', async () => {
    const prisma = {
      instanceSettings: { upsert: vi.fn(() => Promise.resolve({ registrationOpen: false, adminUserId: null })) },
      user: { count: vi.fn(() => Promise.resolve(0)) },
    };
    expect(await new InstanceService(prisma as unknown as PrismaService).publicRegistrationOpen()).toBe(true);
    prisma.user.count.mockResolvedValue(2);
    expect(await new InstanceService(prisma as unknown as PrismaService).publicRegistrationOpen()).toBe(false);
  });
});

describe('registration without an invitation is limited (audit of 26/11)', () => {
  it('stops after eight refused probes from one address, and refuses closed registration before hashing', async () => {
    const { service, tx } = build({ users: 1, registrationOpen: true, emailTaken: true });
    const statuses = await Promise.all(
      Array.from({ length: 30 }, () =>
        service.register(input, '10.0.0.9').then(
          () => 201,
          (e: { getStatus(): number }) => e.getStatus(),
        ),
      ),
    );
    expect([statuses.filter((s) => s === 400).length, statuses.filter((s) => s === 429).length]).toEqual([8, 22]);
    expect(tx.user.create).not.toHaveBeenCalled();
    const closed = build({ users: 1, registrationOpen: false });
    await expect(closed.service.register(input, '10.0.0.9')).rejects.toBeInstanceOf(ForbiddenException);
    expect(closed.order).toEqual([]);
  });

  it('a registration refused because registration is closed is not a credential guess: it does not use up the address budget (senior review, 02 L1-01)', async () => {
    const throttle = new CredentialThrottle();
    const { service } = build({ users: 1, registrationOpen: false }, throttle);
    for (let i = 0; i < 30; i++) {
      await expect(service.register(input, '10.0.0.11')).rejects.toBeInstanceOf(ForbiddenException);
    }
    // The same address can still sign in: its budget was not spent on refused registrations.
    await expect(throttle.begin('10.0.0.11', 'login|alguem@exemplo.local')).resolves.toBeDefined();
  });

  it('successful registrations are never locked out', async () => {
    const { service } = build({ users: 1, registrationOpen: true });
    for (let i = 0; i < 40; i++) await service.register(input, '10.0.0.10');
  }, 60_000);
});
