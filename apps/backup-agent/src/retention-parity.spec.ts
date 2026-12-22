// backup.sh deletes the sets and the service shows which ones will go. The two
// rules are written twice (shell and TypeScript), so they are compared here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listBackups, planRetention } from './backups';

const LIB = path.resolve(__dirname, '../../../deploy/scripts/lib.sh');
const NOW = new Date('2026-11-20T00:00:00Z');
const STAMP = '20261120T000000Z';

interface Fixture {
  name: string;
  missing?: string;
  damaged?: boolean;
  rehearsed?: boolean;
  legacy?: boolean;
  empty?: boolean;
  /** Users in the database the set was made from (the `users` line of counts.txt). */
  users?: number;
}

function build(sets: Fixture[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity '));
  for (const s of sets) {
    const set = path.join(dir, s.name);
    fs.mkdirSync(set);
    const files = ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS', 'INFO.txt', ...(s.legacy ? [] : ['migrations.txt'])];
    const counts = `households 1\nusers ${s.users ?? 1}\n`;
    for (const f of files) if (f !== s.missing) fs.writeFileSync(path.join(set, f), s.empty ? '' : f === 'counts.txt' ? counts : 'x');
    if (s.missing !== 'INFO.txt' && !s.empty) {
      fs.writeFileSync(path.join(set, 'INFO.txt'), `created_utc=x ${s.legacy ? '' : 'meta=2 '}${s.damaged ? 'originals_damaged=2' : ''}\n`);
    }
    if (s.rehearsed) fs.writeFileSync(path.join(set, 'REHEARSED'), 'rehearsed_utc=2026-11-01T04:00:00Z\n');
  }
  fs.mkdirSync(path.join(dir, 'unrelated folder'));
  fs.mkdirSync(path.join(dir, '.partial-home-erp-20261119T030000Z'));
  return dir;
}

const shellPlan = (dir: string, keep: number) =>
  execFileSync('bash', ['-c', 'source "$1"; plan_retention "$2" "$3" "$4"', 'bash', LIB, dir, String(keep), STAMP], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .sort();

const serviceplan = (dir: string, keep: number) => planRetention(listBackups({ id: 'd', path: dir }), keep, NOW).sort();

const day = (d: number) => `home-erp-202611${String(d).padStart(2, '0')}T030000Z`;

const CASES: Record<string, Fixture[]> = {
  plain: [1, 2, 3, 4, 5].map((d) => ({ name: day(d) })),
  'future, incomplete, damaged, legacy and safety sets': [
    { name: day(1), rehearsed: true },
    { name: day(2) },
    { name: day(3), legacy: true },
    { name: day(4) },
    { name: day(5), missing: 'db.dump' },
    { name: day(6), missing: 'migrations.txt' },
    { name: day(7), damaged: true, rehearsed: true },
    { name: day(8) },
    { name: 'home-erp-20990101T030000Z' },
    { name: 'home-erp-prerestore-20261001T030000Z' },
  ],
  empty: [],
  'sets of a database that had lost every user, the newest one rehearsed': [
    { name: day(1) },
    { name: day(2) },
    { name: day(3), users: 0 },
    { name: day(4), users: 0 },
    { name: day(5), users: 0, rehearsed: true },
  ],
  'a set made only of empty files': [{ name: day(1) }, { name: day(2) }, { name: day(3), empty: true }, { name: day(4), empty: true }],
};

describe('retention: the script and the service agree', () => {
  for (const [label, sets] of Object.entries(CASES)) {
    for (const keep of [1, 2, 3, 20]) {
      it(`${label}, keeping ${keep}`, () => {
        const dir = build(sets);
        expect(shellPlan(dir, keep)).toEqual(serviceplan(dir, keep));
      });
    }
  }

  // The database lost and recreated with its tables, the schedule still on.
  it('sets with no users never push out one that has them, and are not deleted either', () => {
    const dir = build(CASES['sets of a database that had lost every user, the newest one rehearsed']!);
    expect([shellPlan(dir, 2), serviceplan(dir, 2)]).toEqual([[], []]);
    expect([shellPlan(dir, 1), serviceplan(dir, 1)]).toEqual([[day(1)], [day(1)]]);
  });

  it('a rehearsal of a set with no users does not take the protection from a good one', () => {
    const dir = build([{ name: day(1), rehearsed: true }, { name: day(2) }, { name: day(3) }, { name: day(4), users: 0, rehearsed: true }]);
    expect([shellPlan(dir, 2), serviceplan(dir, 2)]).toEqual([[], []]);
  });

  it.each(['', 'x', 'users abc\n', 'households 1\n', 'users 00\n'])(
    'counts that do not show a user (%j) protect the set in both',
    (counts) => {
      const dir = build([1, 2, 3].map((d) => ({ name: day(d) })));
      fs.writeFileSync(path.join(dir, day(1), 'counts.txt'), counts);
      expect([shellPlan(dir, 2), serviceplan(dir, 2)]).toEqual([[], []]);
    },
  );

  it('sets made only of empty files never push a good one out', () => {
    expect(shellPlan(build(CASES['a set made only of empty files']!), 2)).toEqual([]);
  });

  it('a linked set is neither counted nor deleted', () => {
    const dir = build([1, 2, 3].map((d) => ({ name: day(d) })));
    fs.symlinkSync(path.join(dir, day(1)), path.join(dir, day(9)));
    expect(shellPlan(dir, 2)).toEqual([day(1)]);
    expect(serviceplan(dir, 2)).toEqual([day(1)]);
  });

  it.skipIf(process.getuid?.() === 0)('a mark that cannot be read protects the set in both', () => {
    const dir = build([{ name: day(1), rehearsed: true }, { name: day(2) }, { name: day(3) }]);
    fs.chmodSync(path.join(dir, day(1), 'REHEARSED'), 0o000);
    expect(shellPlan(dir, 2)).toEqual([]);
    expect(serviceplan(dir, 2)).toEqual([]);
  });

  it('the shell rule itself keeps the newest rehearsed set and every set it does not understand', () => {
    const dir = build(CASES['future, incomplete, damaged, legacy and safety sets']!);
    expect(shellPlan(dir, 2)).toEqual([day(2), day(3)]);
  });
});
