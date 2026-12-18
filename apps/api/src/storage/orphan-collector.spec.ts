import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { OrphanCollector } from "./orphan-collector";
import type { StoragePort, StoredBlobInfo } from "./storage.port";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-18T12:00:00Z");
const OLD = new Date(NOW.getTime() - 2 * DAY);

function fakeStorage(files: Record<string, StoredBlobInfo[]>) {
  const deleted: Array<[string, string]> = [];
  const remove = vi.fn((household: string, key: string) => {
    deleted.push([household, key]);
    return Promise.resolve();
  });
  const storage = {
    list: vi.fn((household: string) => Promise.resolve(files[household] ?? [])),
    delete: remove,
  } as unknown as StoragePort;
  return { storage, deleted, remove };
}

function fakePrisma(households: Record<string, string[]>, households_: string[]) {
  return {
    household: { findMany: vi.fn(() => Promise.resolve(households_.map((id) => ({ id })))) },
    fileObject: {
      findMany: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve((households[where.householdId] ?? []).map((storageKey) => ({ storageKey }))),
      ),
    },
  };
}

describe("OrphanCollector (#132)", () => {
  it("deletes only the orphans of each household, using that household's references", async () => {
    const h1 = randomUUID();
    const h2 = randomUUID();
    const kept1 = randomUUID();
    const orphan1 = randomUUID();
    const orphan2 = randomUUID();
    // h2 has a blob with the same key as h1's kept one: it is NOT referenced in h2.
    const { storage, deleted } = fakeStorage({
      [h1]: [
        { key: kept1, modifiedAt: OLD },
        { key: orphan1, modifiedAt: OLD },
      ],
      [h2]: [{ key: kept1, modifiedAt: OLD }, { key: orphan2, modifiedAt: OLD }],
    });
    const prisma = fakePrisma({ [h1]: [kept1], [h2]: [] }, [h1, h2]);
    const collector = new OrphanCollector(prisma, storage, () => NOW, DAY);

    const report = await collector.run();

    expect(deleted).toEqual([
      [h1, orphan1],
      [h2, kept1],
      [h2, orphan2],
    ]);
    expect(report).toEqual({ scanned: 4, deleted: 3, failed: 0 });
  });

  it("keeps going when one delete fails, and reports it", async () => {
    const h = randomUUID();
    const a = randomUUID();
    const b = randomUUID();
    const { storage, deleted, remove } = fakeStorage({
      [h]: [
        { key: a, modifiedAt: OLD },
        { key: b, modifiedAt: OLD },
      ],
    });
    remove.mockImplementationOnce(() => Promise.reject(new Error("disk busy")));
    const prisma = fakePrisma({ [h]: [] }, [h]);
    const collector = new OrphanCollector(prisma, storage, () => NOW, DAY);

    const report = await collector.run();

    expect(deleted).toEqual([[h, b]]);
    expect(report).toEqual({ scanned: 2, deleted: 1, failed: 1 });
  });
});

describe("OrphanCollector during a restore (#132)", () => {
  it("does not touch storage while maintenance is on: a restore swaps the files and the database", async () => {
    const h1 = randomUUID();
    const orphan = randomUUID();
    const { storage, deleted } = fakeStorage({ [h1]: [{ key: orphan, modifiedAt: OLD }] });
    const prisma = fakePrisma({ [h1]: [] }, [h1]);
    const maintenance = { current: () => ({ since: "x", phase: "Restauro" }), beginWork: vi.fn(() => () => {}) };
    const collector = new OrphanCollector(prisma, storage, () => NOW, DAY, maintenance);

    const report = await collector.run();

    expect(deleted).toEqual([]);
    expect(maintenance.beginWork).not.toHaveBeenCalled();
    expect(report).toEqual({ scanned: 0, deleted: 0, failed: 0 });
  });

  it("counts each household as work in flight, so a restore waits for it to end", async () => {
    const h1 = randomUUID();
    const orphan = randomUUID();
    const { storage, remove } = fakeStorage({ [h1]: [{ key: orphan, modifiedAt: OLD }] });
    const prisma = fakePrisma({ [h1]: [] }, [h1]);
    let inFlight = 0;
    let seenWhileDeleting = -1;
    remove.mockImplementation(() => {
      seenWhileDeleting = inFlight;
      return Promise.resolve();
    });
    const maintenance = {
      current: () => null,
      beginWork: () => {
        inFlight += 1;
        return () => {
          inFlight -= 1;
        };
      },
    };
    const collector = new OrphanCollector(prisma, storage, () => NOW, DAY, maintenance);

    await collector.run();

    expect(remove).toHaveBeenCalledWith(h1, orphan);
    expect(seenWhileDeleting).toBe(1);
    expect(inFlight).toBe(0);
  });
});
