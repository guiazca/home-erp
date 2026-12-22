// BKP-013: os restos de um restauro que nunca terminou — a base `<db>_restore_<data>`
// e a pasta `.restore-staging-<data>` — não podem ficar para sempre, e nunca podem
// ser apagados enquanto outra operação ou outro uso os tiver. As cópias
// `_pre_restore_` e `.pre-restore-*` são decisão do proprietário e ficam sempre.
// Os scripts reais correm aqui, com as ferramentas do PostgreSQL substituídas por
// stubs que registam cada consulta.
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

const OLD = '20261101T030000Z';
const CURRENT = '20261201T120000Z';
const DB = 'homeerp';

// Stub de psql: regista a consulta e responde às que a limpeza e o restauro fazem.
const PSQL_STUB = `#!/usr/bin/env bash
q="$*"
printf '%s\\n' "$q" >> "$SQL_LOG"
case "$q" in
  *"datname ~ '^${DB}_restore_"*)
    if [[ -n "\${FAIL_LISTING:-}" ]]; then echo "psql: erro simulado" >&2; exit 1; fi
    cat "$LEFTOVER_LIST" ;;
  *"from pg_stat_activity"*)
    n=0
    while IFS= read -r a; do [[ -n "$a" && "$q" == *"datname='$a'"* ]] && n=1; done < "$ACTIVE_LIST"
    echo "$n" ;;
  *"count(*) from pg_database where datname="*) echo 0 ;;
  *) ;;
esac
`;

function makeSet(): string {
  const files = ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt'];
  const set = path.join(tmp('leftovers-set-'), 'home-erp-20261101T030000Z');
  fs.mkdirSync(set);
  for (const f of files) fs.writeFileSync(path.join(set, f), f === 'counts.txt' ? 'users 1\n' : `${f}\n`);
  const archive = path.join(tmp('leftovers-files-'));
  fs.writeFileSync(path.join(archive, 'a.txt'), 'a\n');
  const sums = spawnSync('tar', ['czf', path.join(set, 'files.tar.gz'), '-C', archive, '.']);
  if (sums.status !== 0) throw new Error('tar falhou');
  // INFO.txt is written first and listed: a set with meta=2 has to cover it (RV-04).
  fs.writeFileSync(path.join(set, 'INFO.txt'), 'created_utc=x meta=2\n');
  const manifest = [...files, 'INFO.txt']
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

interface Fixture {
  leftoverDbs?: string[];
  activeDbs?: string[];
  failListing?: boolean;
}

function setup(fx: Fixture) {
  const root = tmp('leftovers-');
  const files = path.join(root, 'files');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(files);
  fs.mkdirSync(bin);
  const sqlLog = path.join(root, 'sql.log');
  const leftoverList = path.join(root, 'leftovers.txt');
  const activeList = path.join(root, 'active.txt');
  fs.writeFileSync(sqlLog, '');
  fs.writeFileSync(leftoverList, (fx.leftoverDbs ?? []).map((n) => `${n}\n`).join(''));
  fs.writeFileSync(activeList, (fx.activeDbs ?? []).map((n) => `${n}\n`).join(''));
  fs.writeFileSync(path.join(bin, 'psql'), PSQL_STUB, { mode: 0o755 });
  // Como nos outros testes de restauro: o dump falso não é lido, só o cabeçalho de --list.
  fs.writeFileSync(
    path.join(bin, 'pg_restore'),
    '#!/usr/bin/env bash\ncase "$*" in *--list*) cat >/dev/null; echo "1; 0 0 TABLE public users" ;; *) cat >/dev/null ;; esac\n',
    { mode: 0o755 },
  );
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    HOME_ERP_MODE: 'direct',
    FILES_DIR: files,
    PGDATABASE: DB,
    SQL_LOG: sqlLog,
    LEFTOVER_LIST: leftoverList,
    ACTIVE_LIST: activeList,
    FAIL_LISTING: fx.failListing ? '1' : '',
    TMPDIR: tmp('leftovers-work-'),
  };
  const sql = (): string[] => fs.readFileSync(sqlLog, 'utf8').split('\n').filter(Boolean);
  return { files, env, sql };
}

/** Chama a função de limpeza diretamente, com o lib.sh real. */
function cleanup(fx: Fixture, current = CURRENT) {
  const s = setup(fx);
  const r = spawnSync(
    'bash',
    ['-c', `source "${path.join(SCRIPTS, 'lib.sh')}"; remove_stale_restore_leftovers "${DB}" "${s.files}" "${current}"`],
    { encoding: 'utf8', env: s.env },
  );
  return { ...s, status: r.status, output: r.stdout + r.stderr };
}

const drops = (lines: string[]) => lines.filter((l) => l.includes('DROP DATABASE'));

describe('BKP-013: bases de restauro que nunca terminou', () => {
  it('apaga a base de restauro de uma execução anterior que já não está em uso', () => {
    const r = cleanup({ leftoverDbs: [`${DB}_restore_${OLD}`] });
    expect(r.status).toBe(0);
    expect(r.sql().join('\n')).toContain(`DROP DATABASE IF EXISTS "${DB}_restore_${OLD}" WITH (FORCE)`);
  });

  it('não apaga a base de restauro da própria execução', () => {
    const r = cleanup({ leftoverDbs: [`${DB}_restore_${CURRENT}`] });
    expect(r.status).toBe(0);
    expect(drops(r.sql())).toEqual([]);
  });

  it('não apaga uma base de restauro com ligações abertas', () => {
    const r = cleanup({ leftoverDbs: [`${DB}_restore_${OLD}`], activeDbs: [`${DB}_restore_${OLD}`] });
    expect(r.status).toBe(0);
    expect(drops(r.sql())).toEqual([]);
  });

  it('apaga também a base de um restauro com sufixo de colisão (-N), com T e Z maiúsculos', () => {
    const collided = `${DB}_restore_${OLD}-2`;
    const r = cleanup({ leftoverDbs: [collided] });
    expect(r.status).toBe(0);
    expect(r.sql().join('\n')).toContain(`DROP DATABASE IF EXISTS "${collided}" WITH (FORCE)`);
  });

  it('não apaga bases com a data em minúsculas (t/z) nem com data incompleta', () => {
    const r = cleanup({
      leftoverDbs: [`${DB}_restore_${OLD.toLowerCase()}`, `${DB}_restore_20261201T1200`, `${DB}_restore_20261201T120000Z-`],
    });
    expect(r.status).toBe(0);
    expect(drops(r.sql())).toEqual([]);
  });

  it('nunca apaga cópias _pre_restore, bases de outros nomes nem nomes fora do formato', () => {
    const r = cleanup({
      leftoverDbs: [`${DB}_pre_restore_${OLD}`, `${DB}_restore_manual`, `outra_restore_${OLD}`, `${DB}_restore_${OLD}_x`],
    });
    expect(r.status).toBe(0);
    expect(drops(r.sql())).toEqual([]);
  });

  it('se não conseguir perguntar ao PostgreSQL, não apaga nada e não falha', () => {
    const r = cleanup({ leftoverDbs: [`${DB}_restore_${OLD}`], failListing: true });
    expect(r.status).toBe(0);
    expect(drops(r.sql())).toEqual([]);
  });
});

describe('BKP-013: pastas de preparação de restauros que nunca terminou', () => {
  it('apaga a pasta de preparação de uma execução anterior, com os ficheiros que tinha', () => {
    const s = setup({});
    const stage = path.join(s.files, `.restore-staging-${OLD}`);
    fs.mkdirSync(stage);
    fs.writeFileSync(path.join(stage, 'documento.pdf'), 'x');
    const r = spawnSync(
      'bash',
      ['-c', `source "${path.join(SCRIPTS, 'lib.sh')}"; remove_stale_restore_leftovers "${DB}" "${s.files}" "${CURRENT}"`],
      { encoding: 'utf8', env: s.env },
    );
    expect(r.status).toBe(0);
    expect(fs.existsSync(stage)).toBe(false);
  });

  it('mantém a pasta da execução atual, as cópias .pre-restore e pastas com outro nome', () => {
    const s = setup({});
    const current = path.join(s.files, `.restore-staging-${CURRENT}`);
    const preRestore = path.join(s.files, `.pre-restore-${OLD}`);
    const manual = path.join(s.files, '.restore-staging-manual');
    for (const d of [current, preRestore, manual]) {
      fs.mkdirSync(d);
      fs.writeFileSync(path.join(d, 'f.txt'), 'x');
    }
    const r = spawnSync(
      'bash',
      ['-c', `source "${path.join(SCRIPTS, 'lib.sh')}"; remove_stale_restore_leftovers "${DB}" "${s.files}" "${CURRENT}"`],
      { encoding: 'utf8', env: s.env },
    );
    expect(r.status).toBe(0);
    expect(fs.existsSync(current)).toBe(true);
    expect(fs.existsSync(preRestore)).toBe(true);
    expect(fs.existsSync(manual)).toBe(true);
  });

  it('não segue uma ligação simbólica com o nome de uma pasta de preparação', () => {
    const s = setup({});
    const outside = tmp('leftovers-outside-');
    fs.writeFileSync(path.join(outside, 'precioso.txt'), 'x');
    fs.symlinkSync(outside, path.join(s.files, `.restore-staging-${OLD}`));
    const r = spawnSync(
      'bash',
      ['-c', `source "${path.join(SCRIPTS, 'lib.sh')}"; remove_stale_restore_leftovers "${DB}" "${s.files}" "${CURRENT}"`],
      { encoding: 'utf8', env: s.env },
    );
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(outside, 'precioso.txt'))).toBe(true);
  });
});

// O restauro real apaga os restos antes de criar a base nova: a ordem é o que o prova.
describe('BKP-013: o restauro limpa os restos antes de começar', () => {
  it('restore-live apaga a base e a pasta de uma execução anterior antes de criar a base nova', () => {
    const s = setup({ leftoverDbs: [`${DB}_restore_${OLD}`] });
    const stage = path.join(s.files, `.restore-staging-${OLD}`);
    fs.mkdirSync(stage);
    fs.writeFileSync(path.join(stage, 'resto.txt'), 'x');
    const r = spawnSync('bash', [path.join(SCRIPTS, 'restore-live.sh'), makeSet()], { encoding: 'utf8', env: s.env });
    const lines = s.sql();
    const dropAt = lines.findIndex((l) => l.includes(`DROP DATABASE IF EXISTS "${DB}_restore_${OLD}"`));
    const createAt = lines.findIndex((l) => l.includes(`CREATE DATABASE "${DB}_restore_`) && !l.includes(OLD));
    expect(dropAt).toBeGreaterThanOrEqual(0);
    expect(createAt).toBeGreaterThan(dropAt);
    expect(fs.existsSync(stage)).toBe(false);
    expect(r.output).not.toContain('FALHA: não foi possível consultar');
  });
});
