import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupService } from './backup.service';
import type { InstanceService } from '../instance/instance.service';
import type { PrismaService } from '../prisma/prisma.service';

/** A value a failed write could carry. It must never reach the server log. */
const SECRET_VALUE = 'VALOR-SENTINELA-AUDITORIA-NAO-REGISTAR';

describe('BackupService audit failure logging', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs a failed audit write without the Prisma message, which can carry the values', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const failure = new Prisma.PrismaClientKnownRequestError(`Invalid invocation: entityId: "${SECRET_VALUE}"`, {
      code: 'P2000',
      clientVersion: '6.19.3',
    });
    const prisma = { auditEvent: { create: vi.fn(() => Promise.reject(failure)) } } as unknown as PrismaService;
    const service = new BackupService(prisma, {} as InstanceService);

    await service.audit('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b', 'backup.created');

    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(SECRET_VALUE);
    expect(logged).toContain('P2000');
  });
  it('refuses the operation when a required audit write fails, so nothing runs unrecorded (L2-03)', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const prisma = { auditEvent: { create: vi.fn(() => Promise.reject(new Error('db down'))) } } as unknown as PrismaService;
    const service = new BackupService(prisma, {} as InstanceService);

    await expect(
      service.audit('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b', 'backup.started', undefined, {
        required: true,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('still lets an ordinary audit failure through, logged, as before', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const prisma = { auditEvent: { create: vi.fn(() => Promise.reject(new Error('db down'))) } } as unknown as PrismaService;
    const service = new BackupService(prisma, {} as InstanceService);

    await expect(service.audit('h', 'u', 'backup.config_changed')).resolves.toBeUndefined();
  });
});
