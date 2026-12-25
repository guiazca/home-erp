import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Store, type BackupConfig } from './state';

const defaults: BackupConfig = {
  destinationId: 'default',
  schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
  retention: { keepLast: 14 },
  lastScheduledSlot: null,
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'state-'));

describe('Store: configuração e operações', () => {
  it('a configuração guardada sobrevive a um novo arranque', () => {
    const dir = tmp();
    new Store(dir, defaults).setConfig({ ...defaults, retention: { keepLast: 3 } });
    expect(new Store(dir, defaults).config.retention.keepLast).toBe(3);
  });

  it('um ficheiro de estado com campos em falta completa-se com as predefinições', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ config: { destinationId: 'usb' }, jobs: [] }));
    expect(new Store(dir, defaults).config).toMatchObject({ destinationId: 'usb', retention: { keepLast: 14 } });
  });

  it('um ficheiro de estado ilegível é guardado de lado antes de se recomeçar: nunca é apagado em silêncio', () => {
    // Regressão: o construtor escrevia por cima com as predefinições e perdia o histórico e o agendamento.
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'state.json'), '{ "config": isto-nao-e-json');
    const s = new Store(dir, defaults);
    expect(s.config).toEqual(defaults);
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('state.json.corrupt-'));
    expect(kept).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, kept[0]!), 'utf8')).toBe('{ "config": isto-nao-e-json');
  });

  it('a recovery from a corrupt state file is reported, not silent (L6-05): the schedule restarts off', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'state.json'), '{ "config": isto-nao-e-json');
    const s = new Store(dir, defaults);
    expect(s.recoveredFrom).toMatch(/state\.json\.corrupt-\d+$/);
  });

  it('a clean start reports no recovery', () => {
    const s = new Store(tmp(), defaults);
    expect(s.recoveredFrom).toBeNull();
  });

  it('um ficheiro de estado sem a lista de operações arranca com o histórico vazio', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ config: { destinationId: 'usb' } }));
    const s = new Store(dir, defaults);
    expect(s.jobs).toEqual([]);
    expect(s.config.destinationId).toBe('usb');
  });

  it('ao retirar uma operação do histórico, o seu ficheiro de registo também é apagado (senior review 02 L6-08)', () => {
    const dir = tmp();
    const s = new Store(dir, defaults);
    const first = s.createJob({ kind: 'backup', trigger: 'manual', destinationId: 'default' });
    s.appendLog(first.id, 'linha antiga');
    expect(fs.existsSync(path.join(dir, 'logs', `${first.id}.log`))).toBe(true);
    for (let i = 0; i < 200; i++) s.createJob({ kind: 'backup', trigger: 'manual', destinationId: 'default' });
    expect(s.findJob(first.id)).toBeUndefined();
    expect(fs.existsSync(path.join(dir, 'logs', `${first.id}.log`))).toBe(false);
  });

  it('encontra uma operação pelo id; um id desconhecido não encontra nada', () => {
    const s = new Store(tmp(), defaults);
    const job = s.createJob({ kind: 'backup', trigger: 'manual', destinationId: 'default' });
    expect(s.findJob(job.id)?.id).toBe(job.id);
    expect(s.findJob('nao-existe')).toBeUndefined();
  });

  it('o histórico guarda só as 200 operações mais recentes', () => {
    const s = new Store(tmp(), defaults);
    for (let i = 0; i < 205; i++) s.createJob({ kind: 'verify', trigger: 'manual', destinationId: 'default' });
    expect(s.jobs).toHaveLength(200);
  });
});

describe('Store: registo de cada operação', () => {
  it('escreve e lê; um registo que não existe lê-se como vazio', () => {
    const s = new Store(tmp(), defaults);
    const job = s.createJob({ kind: 'backup', trigger: 'manual', destinationId: 'default' });
    s.appendLog(job.id, 'primeira linha');
    expect(s.readLog(job.id)).toMatch(/primeira linha\n$/);
    expect(s.readLog('nao-existe')).toBe('');
  });

  it('o registo tem um tamanho máximo: não cresce sem limite', () => {
    const dir = tmp();
    const s = new Store(dir, defaults);
    const job = s.createJob({ kind: 'backup', trigger: 'manual', destinationId: 'default' });
    for (let i = 0; i < 6_000; i++) s.appendLog(job.id, 'x'.repeat(100));
    expect(fs.statSync(path.join(dir, 'logs', `${job.id}.log`)).size).toBeLessThan(256 * 1024 + 200);
  });

  it.skipIf(process.getuid?.() === 0)('um registo que não pode ser escrito não derruba a operação', () => {
    const dir = tmp();
    const s = new Store(dir, defaults);
    fs.chmodSync(path.join(dir, 'logs'), 0o500);
    try {
      expect(() => s.appendLog('job-x', 'linha')).not.toThrow();
    } finally {
      fs.chmodSync(path.join(dir, 'logs'), 0o700);
    }
  });
});

describe('Store: durabilidade da escrita (senior review, 02 L6-04)', () => {
  it('syncs the new state to disk before it replaces the old file, so a power cut cannot leave it truncated', () => {
    const dir = tmp();
    const store = new Store(dir, defaults);
    const order: string[] = [];
    const realSync = fs.fsyncSync;
    const realRename = fs.renameSync;
    const sync = vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
      order.push('fsync');
      realSync(fd);
    });
    const rename = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      order.push('rename');
      realRename(from, to);
    });
    try {
      store.setConfig({ ...defaults, retention: { keepLast: 5 } });
    } finally {
      sync.mockRestore();
      rename.mockRestore();
    }
    expect(order).toEqual(['fsync', 'rename']);
  });
});
