// QA-001 BKP-008: a restore may only take its safety backup once the API has
// confirmed that it is blocked and that no write is still in progress.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type { PrismaService } from '../../src/platform/prisma/prisma.service';
import { ChargeTopUp } from '../../src/modules/finance/recurring/charge-top-up';
import type { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { MaintenanceController } from '../../src/platform/maintenance/maintenance.controller';
import { MaintenanceMiddleware } from '../../src/platform/maintenance/maintenance.middleware';
import { MaintenanceService } from '../../src/platform/maintenance/maintenance.service';

// Every directory made here is removed after each test (senior review L04-13).
const flagDirs: string[] = [];
const flag = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiesce-'));
  flagDirs.push(dir);
  return path.join(dir, 'maintenance.json');
};
const block = (file: string, jobId = 'job-1') => fs.writeFileSync(file, JSON.stringify({ since: 's', phase: 'Restauro', jobId }));

const gate = () => {
  let open!: () => void;
  const passed = new Promise<void>((resolve) => (open = resolve));
  return { passed, open };
};

const servers: http.Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  for (const dir of flagDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A real HTTP server with the maintenance middleware in front of one slow write. */
async function serve(maintenance: MaintenanceService) {
  const app = new ExpressAdapter().getInstance<import('express').Express>();
  const middleware = new MaintenanceMiddleware(maintenance);
  const writing = gate();
  const arrived = gate();
  const finished = gate();
  app.use((req: Request, res: Response, next: NextFunction) => middleware.use(req, res, next));
  app.post('/api/v1/slow-write', (_req: Request, res: Response) => {
    arrived.open();
    void writing.passed.then(() => {
      res.status(201).json({ ok: true });
      finished.open();
    });
  });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/slow-write`;
  return { url, arrived, writing, finished };
}

describe('quiescence reported to the backup service', () => {
  const status = (maintenance: MaintenanceService) => new MaintenanceController(maintenance).status();

  it('says which block it sees and that nothing is in progress', () => {
    const file = flag();
    const maintenance = new MaintenanceService(file);
    block(file, 'job-42');
    expect(status(maintenance)).toMatchObject({ active: true, blockId: 'job-42', drained: true });
  });

  it('reads the flag again instead of answering from its cache', () => {
    const file = flag();
    const maintenance = new MaintenanceService(file);
    expect(maintenance.current()).toBeNull();
    block(file, 'job-7');
    expect(status(maintenance)).toMatchObject({ active: true, blockId: 'job-7' });
  });

  it('is not drained while a request admitted before the block is still being handled', async () => {
    const file = flag();
    const maintenance = new MaintenanceService(file);
    const { url, arrived, writing, finished } = await serve(maintenance);
    const response = fetch(url, { method: 'POST' });
    await arrived.passed;
    block(file);

    expect(status(maintenance)).toMatchObject({ active: true, drained: false });
    // A request arriving now is refused, and does not count.
    expect((await fetch(url, { method: 'POST' })).status).toBe(503);

    writing.open();
    await finished.passed;
    expect((await response).status).toBe(201);
    expect(status(maintenance)).toMatchObject({ active: true, drained: true });
  });

  it('still counts the work when the client has given up: the server goes on writing', async () => {
    const file = flag();
    const maintenance = new MaintenanceService(file);
    const { url, arrived, writing, finished } = await serve(maintenance);
    const abort = new AbortController();
    const response = fetch(url, { method: 'POST', signal: abort.signal }).catch(() => 'aborted');
    await arrived.passed;
    abort.abort();
    await response;
    await new Promise((r) => setTimeout(r, 50)); // the socket closes on the server
    block(file);

    expect(status(maintenance)).toMatchObject({ drained: false });
    writing.open();
    await finished.passed;
    expect(status(maintenance)).toMatchObject({ drained: true });
  });
});

describe('automatic charge generation during a restore', () => {
  const rules = [1, 2, 3].map((n) => ({ id: `rule-${n}`, householdId: 'h' }));
  const prisma = { recurringRule: { findMany: () => Promise.resolve(rules) } } as unknown as PrismaService;

  it('does not generate anything while the block is on, from the start', async () => {
    const file = flag();
    block(file);
    const maintenance = new MaintenanceService(file);
    const generated: string[] = [];
    const recurring = { generateCharges: (_h: string, id: string) => Promise.resolve(generated.push(id)) } as unknown as RecurringService;

    await new ChargeTopUp(prisma, recurring, maintenance).run();

    expect(generated).toEqual([]);
  });

  it('counts the rule being generated, and stops before the next one once blocked', async () => {
    const file = flag();
    const maintenance = new MaintenanceService(file);
    const started = gate();
    const release = gate();
    const generated: string[] = [];
    const recurring = {
      generateCharges: async (_h: string, id: string) => {
        generated.push(id);
        started.open();
        await release.passed;
        return 1;
      },
    } as unknown as RecurringService;

    const run = new ChargeTopUp(prisma, recurring, maintenance).run();
    await started.passed;
    block(file);
    expect(new MaintenanceController(maintenance).status()).toMatchObject({ active: true, drained: false });

    release.open();
    await run;
    expect(generated).toEqual(['rule-1']);
    expect(new MaintenanceController(maintenance).status()).toMatchObject({ drained: true });
  });
});
