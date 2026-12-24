/**
 * Orphan blob removal is audited in the real database (#284). Synthetic data only.
 * The storage lives in a temporary directory, so nothing is written under data/.
 */
import { mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';
import { STORAGE_PORT, type StoragePort } from '../../src/platform/storage/storage.port';
import { OrphanCollector } from '../../src/platform/storage/orphan-collector';

const DAY = 24 * 60 * 60 * 1000;

let t: TestApp;
let storageDir: string;
let owner: Session;
let storage: StoragePort;

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'home-erp-orphan-'));
  process.env.STORAGE_DIR = storageDir;
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Orfaos Dono');
  storage = t.app.get(STORAGE_PORT, { strict: false });
});

afterAll(async () => {
  await t.close();
  rmSync(storageDir, { recursive: true, force: true });
  delete process.env.STORAGE_DIR;
});

describe('orphan removal is audited (#284)', () => {
  it('writes a SYSTEM audit event for the removed blob and removes the file', async () => {
    const key = randomUUID();
    await storage.put(owner.householdId, key, Buffer.from('ficheiro-orfao-ficticio'));
    const old = new Date(Date.now() - 2 * DAY);
    utimesSync(join(storageDir, owner.householdId, key), old, old);

    const report = await new OrphanCollector(t.prisma, storage, () => new Date(), DAY).run();

    expect(report.deleted).toBeGreaterThanOrEqual(1);
    expect(await storage.exists(owner.householdId, key)).toBe(false);
    const rows = await t.prisma.auditEvent.findMany({
      where: { householdId: owner.householdId, action: 'storage.orphan_removed', entityId: key },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'SYSTEM', entityType: 'StoredBlob' });
    expect(rows[0]!.reason).not.toContain('ficticio');
  });
});
