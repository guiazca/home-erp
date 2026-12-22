// BKP-013, integração: a limpeza de restos de restauros interrompidos corre o
// lib.sh real contra um PostgreSQL 17 real (contentor temporário, sem rede para
// o exterior). Ao contrário de restore-leftovers.spec.ts, aqui as bases existem
// de facto e uma ligação aberta impede o apagamento.
// Requer Docker. Sem Docker, o teste é saltado com aviso explícito.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPTS = path.resolve(__dirname, '../../../deploy/scripts');
const IMAGE = process.env.TOOLS_IMAGE ?? 'postgres:17-bookworm';
const DB = 'homeerp';
const OLD = '20261101T030000Z';
const CURRENT = '20261201T120000Z';
const token = `${process.pid}-${Math.random().toString(16).slice(2, 10)}`;
const name = `home-erp-itest-leftovers-${token}`;
const label = `home-erp.itest=${token}`;

const docker = (args: string[], input?: string) =>
  execFileSync('docker', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const psql = (sql: string) => docker(['exec', name, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-At', '-c', sql]);

function dockerAvailable(): boolean {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

const available = dockerAvailable();
if (!available) console.warn('[itest] Docker indisponível: restore-leftovers.itest.ts saltado.');

// Quase tudo o que o teste pede é lento (arranque do PostgreSQL), por isso um só contentor.
const describeIfDocker = available ? describe : describe.skip;

describeIfDocker('BKP-013 integração: limpeza com PostgreSQL real', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leftovers-itest-'));
  let sleeper: string | undefined;

  beforeAll(() => {
    docker(['run', '-d', '--rm', '--name', name, '--label', label, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', IMAGE]);
    // Espera pelo servidor final por TCP, como wait_pg_ready (CON-017).
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      ready =
        spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres'], { stdio: 'ignore' })
          .status === 0;
      if (!ready) spawnSync('sleep', ['1']);
    }
    if (!ready) throw new Error('PostgreSQL de teste não aceitou ligações TCP');
    docker(['cp', path.join(SCRIPTS, 'lib.sh'), `${name}:/tmp/lib.sh`]);
    docker(['exec', name, 'mkdir', '-p', '/data/files']);
  }, 180_000);

  afterAll(() => {
    if (sleeper) spawnSync('docker', ['rm', '-f', sleeper], { stdio: 'ignore' });
    spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('apaga só os restos com o formato exato, poupa o resto e não toca em bases em uso', () => {
    psql(`CREATE DATABASE ${DB}`);
    // Órfãs com formato válido: têm de desaparecer (inclui sufixo de colisão).
    psql(`CREATE DATABASE "${DB}_restore_${OLD}"`);
    psql(`CREATE DATABASE "${DB}_restore_${OLD}-2"`);
    // Protegidas: cópia pre_restore, execução atual, formato inválido e minúsculas.
    psql(`CREATE DATABASE "${DB}_pre_restore_${OLD}"`);
    psql(`CREATE DATABASE "${DB}_restore_${CURRENT}"`);
    psql(`CREATE DATABASE "${DB}_restore_20261201T1200"`);
    psql(`CREATE DATABASE "${DB}_restore_${OLD.toLowerCase()}"`);
    // Com ligação aberta: não pode ser apagada, mesmo sendo órfã.
    psql(`CREATE DATABASE "${DB}_restore_20261115T100000Z"`);
    sleeper = docker([
      'run',
      '-d',
      '--rm',
      '--network',
      `container:${name}`,
      IMAGE,
      'psql',
      '-h',
      '127.0.0.1',
      '-U',
      'postgres',
      '-d',
      `${DB}_restore_20261115T100000Z`,
      '-c',
      'select pg_sleep(120)',
    ]);
    // Dá tempo à ligação de aparecer em pg_stat_activity.
    for (let i = 0; i < 30 && psql(`select count(*) from pg_stat_activity where datname='${DB}_restore_20261115T100000Z'`) === '0'; i++) {
      spawnSync('sleep', ['1']);
    }

    // Pasta de preparação órfã + protegidas.
    docker([
      'exec',
      name,
      'sh',
      '-c',
      `mkdir -p /data/files/.restore-staging-${OLD} /data/files/.restore-staging-${CURRENT} /data/files/.pre-restore-${OLD} && echo keep > /data/files/keep.txt`,
    ]);

    const run = spawnSync(
      'docker',
      [
        'exec',
        '-e',
        'PGHOST=127.0.0.1',
        '-e',
        'PGUSER=postgres',
        '-e',
        `PGDATABASE=${DB}`,
        name,
        'bash',
        '-c',
        `source /tmp/lib.sh; remove_stale_restore_leftovers ${DB} /data/files ${CURRENT}`,
      ],
      { encoding: 'utf8' },
    );
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toContain(`apagada a base de um restauro que não terminou: «${DB}_restore_${OLD}»`);
    expect(run.stderr).toContain(`«${DB}_restore_${OLD}-2»`);

    const dbs = psql(`select datname from pg_database where datname like '${DB}%' order by 1`).split('\n');
    expect(dbs).not.toContain(`${DB}_restore_${OLD}`);
    expect(dbs).not.toContain(`${DB}_restore_${OLD}-2`);
    expect(dbs).toEqual(
      expect.arrayContaining([
        DB,
        `${DB}_pre_restore_${OLD}`,
        `${DB}_restore_${CURRENT}`,
        `${DB}_restore_20261201T1200`,
        `${DB}_restore_${OLD.toLowerCase()}`,
        `${DB}_restore_20261115T100000Z`, // ligação aberta
      ]),
    );

    const files = docker(['exec', name, 'ls', '-A', '/data/files']).split('\n');
    expect(files).not.toContain(`.restore-staging-${OLD}`);
    expect(files).toContain(`.restore-staging-${CURRENT}`);
    expect(files).toContain(`.pre-restore-${OLD}`);
    expect(files).toContain('keep.txt');
  }, 180_000);
});
