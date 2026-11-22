import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { backupPath, isBackupName, listBackups, planRetention, type BackupSummary } from './backups';

describe('nomes e caminhos de backup', () => {
  it('aceita só o formato gerado pelos scripts', () => {
    expect(isBackupName('home-erp-20261122T030000Z')).toBe(true);
    expect(isBackupName('home-erp-prerestore-20261122T030000Z')).toBe(true);
  });
  it.each(['../etc', 'home-erp-20261122T030000Z/../x', '/etc/passwd', 'home-erp-2026', '.partial-home-erp-20261122T030000Z', 'home-erp-20261122T030000Z ', '', 'a'.repeat(300)])(
    'recusa %j',
    (n) => {
      expect(isBackupName(n)).toBe(false);
      expect(() => backupPath({ id: 'd', path: '/backups/d' }, n)).toThrow();
    },
  );
  it('o caminho fica sempre dentro do destino', () => {
    expect(backupPath({ id: 'd', path: '/backups/d' }, 'home-erp-20261122T030000Z')).toBe('/backups/d/home-erp-20261122T030000Z');
  });
});

describe('listBackups e retenção', () => {
  const mk = (names: string[], complete = true) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
    for (const n of names) {
      fs.mkdirSync(path.join(dir, n));
      if (complete) for (const f of ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS']) fs.writeFileSync(path.join(dir, n, f), 'x'.repeat(10));
      if (complete) fs.writeFileSync(path.join(dir, n, 'INFO.txt'), n.includes('20261101') ? 'created_utc=x project=home-erp' : 'created_utc=x app_version=0.2.0 kind=regular meta=2 schema_count=3 schema_latest=20261103_c');
    }
    return dir;
  };

  it('lista do mais recente para o mais antigo, ignora parciais e lixo', () => {
    const dir = mk(['home-erp-20261101T030000Z', 'home-erp-20261103T030000Z', 'home-erp-prerestore-20261102T030000Z']);
    fs.mkdirSync(path.join(dir, '.partial-home-erp-20261104T030000Z'));
    fs.mkdirSync(path.join(dir, 'outra-coisa'));
    const list = listBackups({ id: 'd', path: dir });
    expect(list.map((b) => b.name)).toEqual(['home-erp-prerestore-20261102T030000Z', 'home-erp-20261103T030000Z', 'home-erp-20261101T030000Z']);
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
    const mkb = (name: string): BackupSummary => ({ name, kind: name.includes('prerestore') ? 'prerestore' : 'scheduled-or-manual', createdAt: '', sizeBytes: 0, complete: true, appVersion: null, legacy: false, schemaLatest: null });
    const all = ['01', '02', '03', '04'].map((d) => mkb(`home-erp-202611${d}T030000Z`)).concat(mkb('home-erp-prerestore-20261001T030000Z'));
    expect(planRetention(all, 2)).toEqual(['home-erp-20261102T030000Z', 'home-erp-20261101T030000Z']);
    expect(planRetention(all, 10)).toEqual([]);
  });
});
