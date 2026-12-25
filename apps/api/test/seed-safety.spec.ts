import { describe, expect, it } from 'vitest';
import { isLocalDatabaseUrl, selectDemoHouseholdIdsToRemove } from '../prisma/seed-safety';

describe('seed: local database host guard (FIN-41)', () => {
  it.each([
    'postgresql://u:p@localhost:5432/homeerp',
    'postgresql://u:p@127.0.0.1:5432/homeerp',
    'postgresql://u:p@[::1]:5432/homeerp',
    'postgres://u:p@localhost/homeerp?schema=public',
  ])('accepts a local host: %s', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(true);
  });

  it.each([
    'postgresql://u:p@db.example.com:5432/homeerp',
    'postgresql://u:p@192.168.1.20:5432/homeerp',
    'postgresql://u:p@localhost.evil.example:5432/homeerp',
    'postgresql://u:p@10.0.0.5:5432/homeerp',
    'postgresql://u:p@[2001:db8::1]:5432/homeerp',
    'postgresql://u:p@localhost:5432/homeerp?host=db.example.com',
  ])('refuses a non-local host: %s', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false);
  });

  it('refuses a missing or unparseable URL', () => {
    expect(isLocalDatabaseUrl(undefined)).toBe(false);
    expect(isLocalDatabaseUrl('')).toBe(false);
    expect(isLocalDatabaseUrl('not a url')).toBe(false);
  });
});

describe('seed: only the household it created is removed (FIN-41)', () => {
  const DEMO = 'Casa de Demonstração';

  it('removes the demo household when the demo user is its only member', () => {
    const ids = selectDemoHouseholdIdsToRemove([{ householdId: 'h-demo', householdName: DEMO, memberCount: 1 }], DEMO);
    expect(ids).toEqual(['h-demo']);
  });

  it('keeps a household with other members, even when it has the demo name', () => {
    const ids = selectDemoHouseholdIdsToRemove([{ householdId: 'h-shared', householdName: DEMO, memberCount: 2 }], DEMO);
    expect(ids).toEqual([]);
  });

  it('keeps a household with a different name (a real household the demo user joined)', () => {
    const ids = selectDemoHouseholdIdsToRemove([{ householdId: 'h-real', householdName: 'Família Silva', memberCount: 1 }], DEMO);
    expect(ids).toEqual([]);
  });

  it('removes only the matching households out of a mixed list', () => {
    const ids = selectDemoHouseholdIdsToRemove(
      [
        { householdId: 'h-demo', householdName: DEMO, memberCount: 1 },
        { householdId: 'h-real', householdName: 'Família Silva', memberCount: 1 },
        { householdId: 'h-shared', householdName: DEMO, memberCount: 3 },
      ],
      DEMO,
    );
    expect(ids).toEqual(['h-demo']);
  });
});
