import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { backupPath, isBackupName, listBackups, planRetention, type BackupSummary } from './backups';

describe('nomes e caminhos de backup', () => {
  it('aceita só o formato gerado pelos scripts', () => {
    expect(isBackupName('home-erp-20261122T030000Z')).toBe(true);
    expect(isBackupName('home-erp-prerestore-20261122T030000Z')).toBe(true);
    expect(isBackupName(20261122)).toBe(false);
  });
  it.each([
    '../etc',
    'home-erp-20261122T030000Z/../x',
    '/etc/passwd',
    'home-erp-2026',
    '.partial-home-erp-20261122T030000Z',
    'home-erp-20261122T030000Z ',
    '',
    'a'.repeat(300),
  ])('recusa %j', (n) => {
    expect(isBackupName(n)).toBe(false);
    expect(() => backupPath({ id: 'd', path: '/backups/d' }, n)).toThrow();
  });
  it('o caminho fica sempre dentro do destino', () => {
    expect(backupPath({ id: 'd', path: '/backups/d' }, 'home-erp-20261122T030000Z')).toBe('/backups/d/home-erp-20261122T030000Z');
  });
});

const summary = (name: string, extra: Partial<BackupSummary> = {}): BackupSummary => ({
  name,
  kind: name.includes('prerestore') ? 'prerestore' : 'scheduled-or-manual',
  createdAt: '',
  sizeBytes: 0,
  complete: true,
  appVersion: null,
  legacy: false,
  schemaLatest: null,
  originalsDamaged: 0,
  holdsInstallation: true,
  rehearsedAt: null,
  ...extra,
});
const day = (d: number) => `home-erp-202611${String(d).padStart(2, '0')}T030000Z`;
const NOW = new Date('2026-11-20T00:00:00Z');

// QA-001 BKP-003 and BKP-006: retention must never destroy the last way back.
describe('retention never destroys the last way back', () => {
  it('ignores sets dated in the future: they neither count nor get deleted', () => {
    const all = [
      summary(day(1)),
      summary(day(2)),
      summary(day(3)),
      summary('home-erp-20990101T030000Z'),
      summary('home-erp-20990102T030000Z'),
    ];
    expect(planRetention(all, 2, NOW)).toEqual([day(1)]);
  });

  it('counts only complete sets and leaves the others alone', () => {
    const all = [
      summary(day(1)),
      summary(day(2)),
      summary(day(3)),
      summary(day(4), { complete: false }),
      summary(day(5), { complete: false }),
    ];
    expect(planRetention(all, 2, NOW)).toEqual([day(1)]);
  });

  it('keeps the newest rehearsed set even when it is older than the ones kept', () => {
    const all = [summary(day(1), { rehearsedAt: '2026-11-01T04:00:00Z' }), summary(day(2)), summary(day(3)), summary(day(4))];
    expect(planRetention(all, 2, NOW)).toEqual([day(2)]);
  });

  it('only the newest rehearsed set is protected', () => {
    const all = [summary(day(1), { rehearsedAt: 'x' }), summary(day(2), { rehearsedAt: 'x' }), summary(day(3)), summary(day(4))];
    expect(planRetention(all, 2, NOW)).toEqual([day(1)]);
  });

  it('a set marked with damaged originals neither counts nor protects', () => {
    const all = [
      summary(day(1)),
      summary(day(2)),
      summary(day(3), { originalsDamaged: 1, rehearsedAt: 'x' }),
      summary(day(4), { originalsDamaged: 2 }),
    ];
    expect(planRetention(all, 2, NOW)).toEqual([]);
  });
});

describe('what a set says about itself', () => {
  it('reads the damage mark and the rehearsal mark', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
    const name = 'home-erp-prerestore-20261102T030000Z';
    fs.mkdirSync(path.join(dir, name));
    for (const f of ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS']) fs.writeFileSync(path.join(dir, name, f), 'x');
    fs.writeFileSync(
      path.join(dir, name, 'INFO.txt'),
      'created_utc=x app_version=0.4.0 kind=prerestore meta=2 schema_count=1 schema_latest=a originals_damaged=3',
    );
    fs.writeFileSync(path.join(dir, name, 'REHEARSED'), 'rehearsed_utc=2026-11-02T04:00:00Z\n');
    expect(listBackups({ id: 'd', path: dir })[0]).toMatchObject({ originalsDamaged: 3, rehearsedAt: '2026-11-02T04:00:00Z' });
  });
  it('uma marca de ensaio que não se consegue ler conta como ensaiada, com data desconhecida', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
    const name = 'home-erp-20261102T030000Z';
    fs.mkdirSync(path.join(dir, name));
    for (const f of ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS']) fs.writeFileSync(path.join(dir, name, f), 'x');
    fs.writeFileSync(
      path.join(dir, name, 'INFO.txt'),
      'created_utc=x app_version=0.4.0 kind=scheduled meta=2 schema_count=1 schema_latest=a originals_damaged=0',
    );
    fs.mkdirSync(path.join(dir, name, 'REHEARSED')); // existe, mas não se lê como ficheiro
    expect(listBackups({ id: 'd', path: dir })[0]).toMatchObject({ rehearsedAt: 'unknown' });
  });
});

describe('listBackups e retenção', () => {
  const mk = (names: string[], complete = true) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
    for (const n of names) {
      fs.mkdirSync(path.join(dir, n));
      if (complete)
        for (const f of ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS'])
          fs.writeFileSync(path.join(dir, n, f), f === 'counts.txt' ? 'users 1\nx\n' : 'x'.repeat(10));
      if (complete)
        fs.writeFileSync(
          path.join(dir, n, 'INFO.txt'),
          n.includes('20261101')
            ? 'created_utc=x project=home-erp'
            : 'created_utc=x app_version=0.2.0 kind=regular meta=2 schema_count=3 schema_latest=20261103_c',
        );
      // A set in the current format (meta=2) always has migrations.txt; verify-backup.sh requires it.
      if (complete && !n.includes('20261101')) fs.writeFileSync(path.join(dir, n, 'migrations.txt'), 'm');
    }
    return dir;
  };

  it('lista do mais recente para o mais antigo, ignora parciais e lixo', () => {
    const dir = mk(['home-erp-20261101T030000Z', 'home-erp-20261103T030000Z', 'home-erp-prerestore-20261102T030000Z']);
    fs.mkdirSync(path.join(dir, '.partial-home-erp-20261104T030000Z'));
    fs.mkdirSync(path.join(dir, 'outra-coisa'));
    const list = listBackups({ id: 'd', path: dir });
    expect(list.map((b) => b.name)).toEqual([
      'home-erp-prerestore-20261102T030000Z',
      'home-erp-20261103T030000Z',
      'home-erp-20261101T030000Z',
    ]);
    expect(list[1]).toMatchObject({ complete: true, sizeBytes: 10 * 4 + 91, appVersion: '0.2.0', createdAt: '2026-11-03T03:00:00Z' });
  });

  it('distingue backups antigos (sem metadados) dos novos', () => {
    const dir = mk(['home-erp-20261101T030000Z', 'home-erp-20261103T030000Z']);
    const list = listBackups({ id: 'd', path: dir });
    expect(list.find((b) => b.name.includes('20261101'))).toMatchObject({ legacy: true, schemaLatest: null });
    expect(list.find((b) => b.name.includes('20261103'))).toMatchObject({ legacy: false, schemaLatest: '20261103_c' });
  });

  it('marca conjuntos incompletos', () => {
    const dir = mk(['home-erp-20261101T030000Z'], false);
    expect(listBackups({ id: 'd', path: dir })[0]?.complete).toBe(false);
  });

  it('destino inexistente devolve lista vazia', () => {
    expect(listBackups({ id: 'd', path: '/nao/existe' })).toEqual([]);
  });

  it('retenção mantém os N mais recentes e nunca toca nos prerestore', () => {
    const mkb = (name: string): BackupSummary => summary(name);
    const all = ['01', '02', '03', '04'].map((d) => mkb(`home-erp-202611${d}T030000Z`)).concat(mkb('home-erp-prerestore-20261001T030000Z'));
    expect(planRetention(all, 2, NOW)).toEqual(['home-erp-20261102T030000Z', 'home-erp-20261101T030000Z']);
    expect(planRetention(all, 10, NOW)).toEqual([]);
  });
});
