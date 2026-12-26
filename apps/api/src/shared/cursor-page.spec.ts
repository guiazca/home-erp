import { describe, expect, it } from 'vitest';
import { PAGE_DEFAULT, PAGE_MAX, cursorTake, pageSize, toCursorPage } from './cursor-page';

type Row = { id: string };

/** Rows already in their total order, as the database returns them with `orderBy … id`. */
function rowsOf(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({ id: `row-${String(i).padStart(5, '0')}` }));
}

/** One page as Prisma answers `take` + `cursor` + `skip: 1`: the cursor row itself is left out. */
function fetchPage(rows: Row[], limit: number, cursor?: string | null) {
  const args = cursorTake(limit, cursor);
  const start = cursor ? rows.findIndex((r) => r.id === cursor) + 1 : 0;
  return toCursorPage(rows.slice(start, start + args.take), limit);
}

/** Walks every page from the first one, as the UI does. */
function walk(rows: Row[], limit: number) {
  const seen: string[] = [];
  let pages = 0;
  let cursor: string | null = null;
  do {
    const page = fetchPage(rows, limit, cursor);
    seen.push(...page.items.map((r) => r.id));
    pages += 1;
    cursor = page.nextCursor;
  } while (cursor);
  return { seen, pages };
}

describe('cursor paging boundaries (#173)', () => {
  // Sizes around the limits in use in the API: 36 (bills, budgets), 50 (default), 100, 200 (max).
  const sizes = [0, 1, 35, 36, 37, 49, 50, 51, 100, 101, 200, 201, 2000];
  for (const limit of [36, 50, 200]) {
    for (const n of sizes) {
      it(`lists every one of ${n} rows exactly once, page size ${limit}`, () => {
        const rows = rowsOf(n);
        const { seen } = walk(rows, limit);
        expect(seen).toEqual(rows.map((r) => r.id));
        expect(new Set(seen).size).toBe(seen.length);
      });
    }
  }

  it('does not ask for a further page when the rows end exactly on the page boundary', () => {
    const { pages } = walk(rowsOf(100), 50);
    expect(pages).toBe(2);
  });

  it('asks for a further page when one row more than a full page exists', () => {
    const { pages, seen } = walk(rowsOf(51), 50);
    expect(pages).toBe(2);
    expect(seen).toHaveLength(51);
  });

  it('caps the requested size and falls back to the default', () => {
    expect(pageSize(undefined)).toBe(PAGE_DEFAULT);
    expect(pageSize(500)).toBe(PAGE_MAX);
    expect(pageSize(36)).toBe(36);
  });

  // FIN-100: a zero, negative or NaN size used to pass through (NaN and 0 break the cursor).
  it('falls back to the default for sizes that are not positive integers (FIN-100)', () => {
    expect(pageSize(0)).toBe(PAGE_DEFAULT);
    expect(pageSize(-5)).toBe(PAGE_DEFAULT);
    expect(pageSize(Number.NaN)).toBe(PAGE_DEFAULT);
    expect(pageSize(2.5)).toBe(2);
  });
});
