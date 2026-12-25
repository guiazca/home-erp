import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * O compat-cli.ts corre ao ser importado (é um programa). Corre-se com argv e
 * process.exit substituídos; o resultado é o código de saída e o que escreveu.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compat-cli-'));
const file = (name: string, lines: string[]): string => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  return f;
};

async function runCli(args: string[]): Promise<{ code: number | undefined; codes: number[]; out: string; err: string }> {
  const codes: number[] = [];
  let out = '';
  let err = '';
  const argv = process.argv;
  process.argv = ['node', 'compat-cli.js', ...args];
  const exit = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => {
    codes.push(c ?? 0);
    return undefined as never;
  }) as never);
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((s: string) => {
    out += s;
    return true;
  }) as never);
  const error = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    err += a.join(' ') + '\n';
  });
  vi.resetModules();
  try {
    await import('./compat-cli');
  } finally {
    process.argv = argv;
    exit.mockRestore();
    write.mockRestore();
    error.mockRestore();
  }
  return { code: codes.at(-1), codes, out, err };
}

/** Argumentos completos; cada teste altera só o que interessa. */
function base(over: Record<string, string> = {}): string[] {
  const v: Record<string, string> = {
    'backup-migrations': file('b.txt', ['0001_init', '0002_contas']),
    'backup-unfinished': '0',
    'live-migrations': file('l.txt', ['0001_init', '0002_contas']),
    metadata: file('m.txt', ['0001_init', '0002_contas']),
    'backup-version': '0.4.0-alpha.0',
    'current-version': '0.4.0-alpha.0',
    ...over,
  };
  return Object.entries(v).flatMap(([k, val]) => [`--${k}`, val]);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('compat-cli: restauro direto (restore-isolated.sh / restore-live.sh)', () => {
  it('esquema e versão iguais: compatível, código 0', async () => {
    const r = await runCli(base());
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/esquema idêntico/);
    expect(r.out).toContain('RESULT compat=compatible codes=-');
  });

  it('backup de um esquema mais recente: bloqueado com código 4 e o motivo', async () => {
    const three = ['0001_init', '0002_contas', '0003_novo'];
    const r = await runCli(base({ 'backup-migrations': file('b3.txt', three), metadata: file('m3.txt', three) }));
    expect(r.code).toBe(4);
    expect(r.out).toContain('BLOQUEIA');
    expect(r.out).toContain('RESULT compat=blocked codes=newer-schema');
  });

  it('um backup de esquema mais antigo exige «older-schema»; com ele reconhecido, passa com código 0', async () => {
    // Backup só com a 1.ª migration; metadados coerentes com o dump, para isolar o motivo.
    const older = base({ 'backup-migrations': file('b0.txt', ['0001_init']), metadata: file('m0.txt', ['0001_init']) });
    const blocked = await runCli(older);
    expect(blocked.code).toBe(4);
    expect(blocked.out).toMatch(/exige reconhecimento «older-schema»/);
    const ok = await runCli([...older, '--ack', 'older-schema']);
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/reconhecido/);
    expect(ok.out).toContain('RESULT compat=compatible codes=older-schema');
  });

  it('um reconhecimento que nenhum motivo exige é reportado como IGNORADO, nunca silenciado', async () => {
    const r = await runCli([...base(), '--ack', 'legacy']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/reconhecimento «legacy» não foi exigido.*IGNORADO/);
  });

  it('um reconhecimento fora da lista de códigos é recusado com código 5', async () => {
    const r = await runCli([...base(), '--ack', 'inventado']);
    expect(r.code).toBe(5);
    expect(r.err).toMatch(/reconhecimento inválido: inventado/);
  });

  it('a non-numeric count of unfinished migrations is refused, not read as zero (L5-01)', async () => {
    for (const bad of ['', 'abc', '1.5', '-1']) {
      const r = await runCli(base({ 'backup-unfinished': bad }));
      expect(r.code).not.toBe(0);
    }
  });

  it('migrations por concluir no backup bloqueiam', async () => {
    const r = await runCli(base({ 'backup-unfinished': '2' }));
    expect(r.code).toBe(4);
    expect(r.out).toContain('codes=unfinished-migrations');
  });

  it('base de destino sem tabela de migrations: exige o reconhecimento «empty-target»', async () => {
    const r = await runCli(base({ 'live-migrations': 'none' }));
    expect(r.code).toBe(4);
    expect(r.out).toMatch(/exige reconhecimento «empty-target»/);
  });

  it('backup sem metadados (anterior à 0.2.0) exige «legacy», e «unknown» conta como versão ausente', async () => {
    const r = await runCli(base({ metadata: 'none', 'backup-version': 'unknown', 'current-version': 'unknown' }));
    expect(r.code).toBe(4);
    expect(r.out).toContain('codes=legacy');
  });

  it('metadados que não coincidem com o dump são bloqueados', async () => {
    const r = await runCli(base({ metadata: file('m2.txt', ['0001_init']) }));
    expect(r.code).toBe(4);
    expect(r.out).toContain('codes=metadata-mismatch');
  });

  it('versões não comparáveis exigem «unverified-version»; com o reconhecimento passam', async () => {
    const blocked = await runCli(base({ 'current-version': 'unknown' }));
    expect(blocked.code).toBe(4);
    expect(blocked.out).toContain('codes=version-unverified');
    const ok = await runCli([...base({ 'current-version': 'unknown' }), '--ack', 'unverified-version']);
    expect(ok.code).toBe(0);
  });

  it('versão do backup «unknown» com metadados presentes, ou versão atual omitida, não são comparadas', async () => {
    const unknownBackup = await runCli(base({ 'backup-version': 'unknown' }));
    expect(unknownBackup.code).toBe(4);
    expect(unknownBackup.out).toContain('codes=version-unverified');
    const args = base();
    const at = args.indexOf('--current-version');
    const omitted = await runCli([...args.slice(0, at), ...args.slice(at + 2)]);
    expect(omitted.code).toBe(4);
    expect(omitted.out).toContain('codes=version-unverified');
  });

  it('backup de uma versão mais recente com o mesmo esquema exige «newer-version»', async () => {
    const r = await runCli(base({ 'backup-version': '0.5.0', 'current-version': '0.4.0' }));
    expect(r.code).toBe(4);
    expect(r.out).toContain('codes=newer-version');
  });

  it('live «none» com backup sem metadados: o destino vazio aparece e não vira “compatível”', async () => {
    const r = await runCli(base({ 'live-migrations': 'none', metadata: 'none' }));
    expect(r.code).toBe(4);
    expect(r.out).toContain('codes=legacy,empty-target');
  });

  it('argumento obrigatório em falta: código 5 e mensagem, sem resultado', async () => {
    const r = await runCli(['--backup-migrations', file('b.txt', ['0001_init']), '--live-migrations', 'none', '--metadata', 'none']);
    expect(r.code).toBe(5);
    expect(r.err).toMatch(/falta --backup-unfinished/);
    expect(r.out).not.toContain('RESULT');
  });

  it('ficheiro de migrations ilegível: código 5, sem resultado', async () => {
    const r = await runCli(base({ 'backup-migrations': path.join(dir, 'nao-existe.txt') }));
    expect(r.code).toBe(5);
    expect(r.err).toMatch(/\[compat\] erro:/);
    expect(r.out).not.toContain('RESULT');
  });
});

// Regressão (fail-open): um valor vazio ou não numérico de --backup-unfinished
// chegava como 0 (Number('') === 0) e a verificação de migrações por concluir deixava passar.
describe('--backup-unfinished tem de ser um inteiro não negativo', () => {
  it.each(['', 'abc', '1.5', '-1', ' '])('recusa o valor %j com erro (código 5), sem passar', async (value) => {
    const r = await runCli(base({ 'backup-unfinished': value }));
    expect(r.code).toBe(5);
    expect(r.codes).not.toContain(0);
    expect(r.err).toContain('backup-unfinished');
  });
});
