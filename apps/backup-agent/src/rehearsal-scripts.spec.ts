// The rehearsal mark protects a set from retention, so what removes it matters:
// only evidence that the set itself is bad. The real scripts run here, with the
// PostgreSQL tools replaced by stubs.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const SCRIPTS = path.resolve(__dirname, '../../../deploy/scripts');
const created: string[] = [];
afterAll(() => created.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const tmp = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
};

const FILES = ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt'];

function makeSet(info = ''): string {
  const set = path.join(tmp('rehearsal-set-'), 'home-erp-20261101T030000Z');
  fs.mkdirSync(set);
  for (const f of FILES) fs.writeFileSync(path.join(set, f), f === 'counts.txt' ? 'users 1\n' : `${f}\n`);
  spawnSync('tar', ['czf', path.join(set, 'files.tar.gz'), '-C', tmp('rehearsal-files-'), '.']);
  // INFO.txt is written first and listed: a set with meta=2 has to cover it (RV-04).
  fs.writeFileSync(path.join(set, 'INFO.txt'), `created_utc=x meta=2 ${info}\n`);
  const manifest = [...FILES, 'INFO.txt']
    .map(
      (f) =>
        `${createHash('sha256')
          .update(fs.readFileSync(path.join(set, f)))
          .digest('hex')}  ${f}\n`,
    )
    .join('');
  fs.writeFileSync(path.join(set, 'SHA256SUMS'), manifest);
  fs.writeFileSync(path.join(set, 'REHEARSED'), 'rehearsed_utc=2026-11-01T04:00:00Z\n');
  return set;
}

/** Runs a script in direct mode with stub PostgreSQL tools; `stubs` overrides their bodies. */
function run(script: string, set: string, stubs: Record<string, string> = {}, extra: Record<string, string> = {}) {
  const bin = tmp('rehearsal-bin-');
  const all = {
    pg_restore: 'case "$*" in *--list*) cat >/dev/null; echo "1; 0 0 TABLE public users" ;; *) cat >/dev/null ;; esac',
    initdb: 'exit 0',
    pg_ctl: 'exit 0',
    createdb: 'exit 0',
    psql: 'echo "users 999"',
    ...stubs,
  };
  for (const [name, body] of Object.entries(all)) fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  const r = spawnSync('bash', [path.join(SCRIPTS, script), set], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME_ERP_MODE: 'direct',
      FILES_DIR: tmp('rehearsal-live-'),
      TMPDIR: tmp('rehearsal-work-'),
      ...extra,
    },
  });
  return { status: r.status, output: r.stdout + r.stderr, marked: fs.existsSync(path.join(set, 'REHEARSED')) };
}

describe('the rehearsal mark', () => {
  it('survives a rehearsal that fails for a reason outside the set', () => {
    const r = run('restore-isolated.sh', makeSet(), { initdb: 'echo "No space left on device" >&2; exit 1' });
    expect(r.status).not.toBe(0);
    expect(r.marked).toBe(true);
  });

  it('survives a pg_restore failure, which may come from the environment', () => {
    const r = run('restore-isolated.sh', makeSet(), {
      pg_restore: 'case "$*" in *--list*) cat >/dev/null; echo "1; 0 0 TABLE public users" ;; *) exit 1 ;; esac',
    });
    expect(r.status).not.toBe(0);
    expect(r.marked).toBe(true);
  });

  it('is removed when the restored contents do not match the set', () => {
    const r = run('restore-isolated.sh', makeSet());
    expect(r.output).toContain('contagens diferentes');
    expect(r.status).not.toBe(0);
    expect(r.marked).toBe(false);
  });

  it('survives a set that could not be read, which proves nothing about it', () => {
    const r = run('verify-backup.sh', makeSet(), {
      sha256sum: 'echo "sha256sum: Input/output error" >&2; exit 1',
      shasum: 'echo "shasum: Input/output error" >&2; exit 1',
    });
    expect(r.output).toContain('não foi possível ler');
    expect(r.status).not.toBe(0);
    expect(r.marked).toBe(true);
  });

  for (const script of ['verify-backup.sh', 'restore-isolated.sh']) {
    it(`is removed when ${script} finds a file that does not match the manifest`, () => {
      const set = makeSet();
      fs.writeFileSync(path.join(set, 'db.dump'), '');
      const r = run(script, set);
      expect(r.status).not.toBe(0);
      expect(r.marked).toBe(false);
    });
  }
});

describe('a damaged set, seen from the host scripts', () => {
  it('is never reported as simply OK by the verification, which still succeeds', () => {
    const r = run('verify-backup.sh', makeSet('originals_damaged=2'));
    expect(r.status).toBe(0);
    expect(r.output.trim().split('\n').at(-1)).toMatch(/AVISO: conjunto INCOMPLETO \(2 .*NÃO é restaurável/);
    expect(r.output).not.toMatch(/\[verify\] OK/);
  });

  it('control: an undamaged set still ends in OK', () => {
    const r = run('verify-backup.sh', makeSet());
    expect(r.output.trim().split('\n').at(-1)).toBe('[verify] OK');
  });

  it('is refused by the rehearsal, with the reason, before anything starts', () => {
    const r = run('restore-isolated.sh', makeSet('originals_damaged=2'), { initdb: 'echo INITDB-RAN; exit 1' });
    expect(r.status).not.toBe(0);
    expect(r.output).toMatch(/FALHA: .*INCOMPLETO.*não pode ser restaurado/);
    expect(r.output).not.toContain('INITDB-RAN');
    expect(r.marked).toBe(false);
  });
});

// restore-full.sh hands the warning to the live restore, which it replaces itself
// with (`exec`), so that signals still reach the rollback.
describe('the live restore after a damaged safety backup', () => {
  const WARNING = '[restore-full] AVISO: o backup de segurança dummy está INCOMPLETO';

  it('repeats the warning as its last line, also when it fails', () => {
    const r = run(
      'restore-live.sh',
      makeSet(),
      { psql: 'exit 1', pg_restore: 'exit 1' },
      { PGDATABASE: 'homeerp', HOME_ERP_SAFETY_WARNING: WARNING },
    );
    expect(r.status).not.toBe(0);
    expect(r.output.trim().split('\n').at(-1)).toBe(WARNING);
  });

  it('control: says nothing about it otherwise', () => {
    const r = run('restore-live.sh', makeSet(), { psql: 'exit 1', pg_restore: 'exit 1' }, { PGDATABASE: 'homeerp' });
    expect(r.output).not.toContain('INCOMPLETO');
  });
});
