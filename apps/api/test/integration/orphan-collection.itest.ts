/**
 * Orphan blob collection (#132) against real PostgreSQL and a real
 * FilesystemStorage in a temporary STORAGE_DIR. Synthetic data only.
 */
import { access, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { FilesystemStorage } from '../../src/platform/storage/filesystem-storage';
import { OrphanCollector, type CollectorMaintenance } from '../../src/platform/storage/orphan-collector';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const DAY_MS = 24 * 60 * 60 * 1000;
const GRACE_MS = DAY_MS;

let root: string;
let storage: FilesystemStorage;

beforeAll(async () => {
  await prisma.$connect();
  root = await mkdtemp(join(tmpdir(), 'home-erp-gc-it-'));
  storage = new FilesystemStorage(root);
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await prisma.$disconnect();
});

const exists = (householdId: string, name: string) =>
  access(join(root, householdId, name)).then(
    () => true,
    () => false,
  );

/** Writes a blob through the adapter and back-dates it, as an old import would have left it. */
async function blob(householdId: string, key: string, ageMs: number) {
  await storage.put(householdId, key, Buffer.from('conteúdo sintético'));
  const past = new Date(Date.now() - ageMs);
  await utimes(join(root, householdId, key), past, past);
}

/** A file object row that refers to a blob, as a committed import does. */
async function fileObject(householdId: string, storageKey: string) {
  await prisma.fileObject.create({
    data: {
      id: newId(),
      householdId,
      storageKey,
      originalName: 'extrato-sintetico.csv',
      mimeDeclared: 'text/csv',
      sizeBytes: 19,
      sha256: 'a'.repeat(64),
    },
  });
}

const collector = (maintenance?: CollectorMaintenance) => new OrphanCollector(prisma, storage, () => new Date(), GRACE_MS, maintenance);

describe('orphan blob collection (#132) on PostgreSQL and the filesystem', () => {
  it('removes an old orphan and keeps the referenced, the recent and the non-UUID file', async () => {
    const { householdId: h } = await makeHousehold(prisma, 'CON-016');
    const orphan = newId();
    const referenced = newId();
    const recent = newId();
    await blob(h, orphan, 3 * DAY_MS);
    await blob(h, referenced, 3 * DAY_MS);
    await fileObject(h, referenced);
    await blob(h, recent, 60 * 1000);
    // Not a server-generated key: never a candidate, whatever its age.
    await writeFile(join(root, h, 'notas-manuais.txt'), 'sintético');
    const past = new Date(Date.now() - 3 * DAY_MS);
    await utimes(join(root, h, 'notas-manuais.txt'), past, past);

    const report = await collector().run();

    expect(await exists(h, orphan)).toBe(false);
    expect(await exists(h, referenced)).toBe(true);
    expect(await exists(h, recent)).toBe(true);
    expect(await exists(h, 'notas-manuais.txt')).toBe(true);
    expect(report.deleted).toBe(1);
    expect(report.failed).toBe(0);
  });

  it('with maintenance active, removes nothing', async () => {
    const { householdId: h } = await makeHousehold(prisma, 'CON-016');
    const orphan = newId();
    await blob(h, orphan, 3 * DAY_MS);

    const underMaintenance: CollectorMaintenance = { current: () => ({ since: new Date() }), beginWork: () => () => {} };
    const report = await collector(underMaintenance).run();

    expect(report.deleted).toBe(0);
    expect(await exists(h, orphan)).toBe(true);
  });
});
