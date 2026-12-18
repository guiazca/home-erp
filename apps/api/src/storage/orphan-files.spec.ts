import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { selectOrphans, type StoredBlob } from "./orphan-files";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-18T12:00:00Z");
const OLD = new Date(NOW.getTime() - 2 * DAY);
const YOUNG = new Date(NOW.getTime() - 60 * 1000);
const GRACE = DAY;

const blob = (modifiedAt: Date, overrides: Partial<StoredBlob> = {}): StoredBlob => ({
  householdId: randomUUID(),
  key: randomUUID(),
  modifiedAt,
  ...overrides,
});

describe("selectOrphans (#132)", () => {
  it("selects an old blob that no file object refers to", () => {
    const orphan = blob(OLD);
    const result = selectOrphans([orphan], new Set(), NOW, GRACE);
    expect(result).toEqual([orphan]);
  });

  it("keeps a blob that a file object still refers to, however old", () => {
    const kept = blob(OLD);
    const result = selectOrphans([kept], new Set([kept.key]), NOW, GRACE);
    expect(result).toEqual([]);
  });

  it("keeps a young blob that no row refers to yet (an import may be committing it)", () => {
    const inFlight = blob(YOUNG);
    const result = selectOrphans([inFlight], new Set(), NOW, GRACE);
    expect(result).toEqual([]);
  });

  it("only touches server-generated keys: a foreign file name is never selected", () => {
    const foreign = blob(OLD, { key: "notes.txt" });
    const result = selectOrphans([foreign], new Set(), NOW, GRACE);
    expect(result).toEqual([]);
  });

  it("decides per blob, in one pass, without deleting the referenced ones", () => {
    const a = blob(OLD);
    const b = blob(OLD);
    const c = blob(YOUNG);
    const result = selectOrphans([a, b, c], new Set([b.key]), NOW, GRACE);
    expect(result).toEqual([a]);
  });
});
