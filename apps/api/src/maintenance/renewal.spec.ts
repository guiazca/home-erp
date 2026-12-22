// What happens around the renewal of the connections after a restore, without a
// database (the behaviour against PostgreSQL is in maintenance-reconnect.itest.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service';
import { MaintenanceModule } from './maintenance.module';
import { MaintenanceService } from './maintenance.service';

const flag = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'maint-')), 'maintenance.json');
const setFlag = (file: string) => fs.writeFileSync(file, '{"since":"x","phase":"Restauro"}');

/** Runs one maintenance from start to end, as the service sees it. */
async function endOfRestore(service: MaintenanceService, file: string): Promise<void> {
  setFlag(file);
  service.current(1_000);
  fs.rmSync(file);
  service.current(2_000);
  await new Promise((r) => setTimeout(r, 20));
}

afterEach(() => vi.restoreAllMocks());

describe('the end of a restore', () => {
  // BKP-018: disconnecting a serving client is what broke it.
  it('renews the connections and never disconnects the client', async () => {
    const prisma = { renewConnections: vi.fn().mockResolvedValue(undefined), $disconnect: vi.fn(), $connect: vi.fn() };
    const providers = Reflect.getMetadata('providers', MaintenanceModule) as Array<{
      provide?: unknown;
      useFactory?: (p: unknown) => MaintenanceService;
    }>;
    const factory = providers.find((p) => p.provide === MaintenanceService)!.useFactory!;
    const file = flag();
    const previous = process.env.MAINTENANCE_FILE;
    process.env.MAINTENANCE_FILE = file;
    const service = factory(prisma);
    try {
      await endOfRestore(service, file);
    } finally {
      service.onModuleDestroy();
      process.env.MAINTENANCE_FILE = previous;
    }
    expect(prisma.renewConnections).toHaveBeenCalledTimes(1);
    expect(prisma.$disconnect).not.toHaveBeenCalled();
    expect(prisma.$connect).not.toHaveBeenCalled();
  });

  it('records a renewal that failed, and lifts maintenance', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const file = flag();
    const service = new MaintenanceService(file, () => Promise.reject(new Error('As ligações à base de dados não recuperaram a tempo.')));
    await endOfRestore(service, file);
    expect(logged.mock.calls.flat().join(' ')).toContain('maintenance_renewal_failed');
    expect(service.current(3_000)).toBeNull();
  });
});

describe('renewConnections', () => {
  // A query that never answers must not keep the API in maintenance for ever.
  it('gives up at the limit even when a query never returns', async () => {
    const prisma = new PrismaService();
    Object.defineProperty(prisma, '$executeRaw', { value: () => new Promise(() => undefined) });
    const started = Date.now();
    await expect(prisma.renewConnections(0, 300)).rejects.toThrow(/não recuperaram/);
    expect(Date.now() - started).toBeLessThan(2_000);
  }, 5_000);
});
