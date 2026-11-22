import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkDestination, mountPointsFrom } from './destinations';

describe('destinos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dest-'));
  const mountinfo = `36 1 8:1 / / rw - ext4 /dev/sda1 rw\n40 36 8:2 / ${dir.replace(/ /g, '\\040')} rw - ext4 /dev/sdb1 rw\n`;

  it('lê pontos de montagem', () => {
    expect(mountPointsFrom(mountinfo).has(dir)).toBe(true);
    expect(mountPointsFrom('41 36 8:3 / /mnt/a\\040b rw - ext4 x rw').has('/mnt/a b')).toBe(true);
  });
  it('aceita um diretório montado e gravável', () => {
    const st = checkDestination({ id: 'd', path: dir }, { requireMount: true, mountinfo });
    expect(st.ok).toBe(true);
    expect(st.freeBytes).toBeGreaterThan(0);
  });
  it('recusa um diretório que não é ponto de montagem', () => {
    const st = checkDestination({ id: 'd', path: dir }, { requireMount: true, mountinfo: '36 1 8:1 / / rw - ext4 x rw' });
    expect(st.ok).toBe(false);
    expect(st.problem).toMatch(/montado/);
  });
  it('sem exigência de montagem aceita o diretório', () => {
    expect(checkDestination({ id: 'd', path: dir }, { requireMount: false }).ok).toBe(true);
  });
  it('recusa inexistente e ficheiro', () => {
    expect(checkDestination({ id: 'd', path: '/nao/existe/mesmo' }, { requireMount: false }).ok).toBe(false);
    const f = path.join(dir, 'ficheiro');
    fs.writeFileSync(f, 'x');
    expect(checkDestination({ id: 'd', path: f }, { requireMount: false }).problem).toMatch(/diretório/);
  });
  it('não revela o caminho do anfitrião na mensagem', () => {
    expect(checkDestination({ id: 'd', path: '/nao/existe/mesmo' }, { requireMount: false }).problem).not.toContain('/nao/existe');
  });
});
