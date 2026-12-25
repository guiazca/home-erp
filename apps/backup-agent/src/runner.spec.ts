import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgentConfig } from './config';
import { KILLED, makeRunner, scriptEnv, stopRunningScripts, type ScriptName } from './runner';

/** Scripts de teste num diretório descartável: o runner executa-os de verdade, com bash. */
function scriptsDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), `#!/bin/bash\n${body}\n`);
  return dir;
}

const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({ PATH: process.env.PATH ?? '/usr/bin:/bin', ...extra });

describe('runner: execução de scripts', () => {
  it('devolve o código, as linhas por ordem e a última linha RESULT', async () => {
    const dir = scriptsDir({
      'backup.sh': 'echo primeira\necho "RESULT name=antigo bytes=1"\necho segunda\necho "RESULT name=home-erp-20261122T030000Z bytes=99"',
    });
    const lines: string[] = [];
    const r = await makeRunner(dir)('backup.sh', ['--prune'], env(), (l) => lines.push(l), 5_000);
    expect(r.code).toBe(0);
    expect(lines).toEqual(['primeira', 'segunda']);
    expect(r.result).toEqual({ name: 'home-erp-20261122T030000Z', bytes: '99' });
  });

  it('a script still running when the agent stops is stopped too, so a restart never recovers beside it (senior review, 02 L6-06)', async () => {
    const dir = scriptsDir({ 'backup.sh': 'sleep 30' });
    const started = Date.now();
    const running = makeRunner(dir)('backup.sh', [], env(), () => undefined, 60_000);
    // Give bash a moment to start the child before the stop.
    await new Promise((r) => setTimeout(r, 200));
    await stopRunningScripts(2_000);
    const r = await running;
    expect(r.code).toBe(KILLED);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('passa os argumentos como vetor, sem shell', async () => {
    const dir = scriptsDir({ 'verify-backup.sh': 'echo "arg=$1"' });
    const lines: string[] = [];
    await makeRunner(dir)('verify-backup.sh', ['/caminho com espaços; rm -rf /'], env(), (l) => lines.push(l), 5_000);
    expect(lines).toEqual(['arg=/caminho com espaços; rm -rf /']);
  });

  it('une uma linha partida entre dois blocos de saída', async () => {
    const dir = scriptsDir({ 'backup.sh': 'printf "par"; sleep 0.1; printf "cial\\n"' });
    const lines: string[] = [];
    await makeRunner(dir)('backup.sh', [], env(), (l) => lines.push(l), 5_000);
    expect(lines).toEqual(['parcial']);
  });

  it('a última linha sem quebra de linha final também chega ao registo', async () => {
    // Regressão: o feed só entregava linhas terminadas em \n, e a última perdia-se em silêncio.
    const dir = scriptsDir({ 'backup.sh': 'echo antes\nprintf "ERRO final sem quebra"' });
    const lines: string[] = [];
    await makeRunner(dir)('backup.sh', [], env(), (l) => lines.push(l), 5_000);
    expect(lines).toEqual(['antes', 'ERRO final sem quebra']);
  });

  it('RESULT aceita valores com "=" (só o primeiro separa a chave)', async () => {
    const dir = scriptsDir({ 'backup.sh': 'echo "RESULT name=a note=x=y"' });
    const r = await makeRunner(dir)('backup.sh', [], env(), () => {}, 5_000);
    expect(r.result).toEqual({ name: 'a', note: 'x=y' });
  });

  it('a saída de erro também chega ao registo, e um RESULT malformado não parte o resto', async () => {
    const dir = scriptsDir({ 'backup.sh': 'echo aviso >&2\necho "RESULT name=x semigual bytes=5"' });
    const lines: string[] = [];
    const r = await makeRunner(dir)('backup.sh', [], env(), (l) => lines.push(l), 5_000);
    expect(lines).toEqual(['aviso']);
    expect(r.result).toEqual({ name: 'x', bytes: '5' });
  });

  it('código de saída diferente de zero é devolvido sem resultado', async () => {
    const dir = scriptsDir({ 'restore-live.sh': 'echo a falhar; exit 3' });
    const r = await makeRunner(dir)('restore-live.sh', [], env(), () => {}, 5_000);
    expect(r).toEqual({ code: 3, result: null });
  });

  it('um processo morto por sinal não lê como código 1 (sem limpeza)', async () => {
    const dir = scriptsDir({ 'backup.sh': 'kill -9 $$' });
    const r = await makeRunner(dir)('backup.sh', [], env(), () => {}, 5_000);
    expect(r.code).toBe(KILLED);
  });

  it('o limite de tempo mata o processo (e os seus filhos) e avisa no registo', async () => {
    const dir = scriptsDir({ 'backup.sh': 'sleep 30 & sleep 30' });
    const lines: string[] = [];
    const started = Date.now();
    const r = await makeRunner(dir)('backup.sh', [], env(), (l) => lines.push(l), 300);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r.code).toBe(KILLED);
    expect(lines.some((l) => l.startsWith('Tempo limite excedido'))).toBe(true);
  });

  it('um programa que não arranca dá 127 e uma mensagem, sem lançar exceção', async () => {
    const dir = scriptsDir({ 'backup.sh': 'echo nunca' });
    const lines: string[] = [];
    const r = await makeRunner(dir)('backup.sh', [], { PATH: '/nao/existe' }, (l) => lines.push(l), 5_000);
    expect(r.code).toBe(127);
    expect(lines.join('\n')).toMatch(/Falha ao iniciar o script/);
  });

  it('um nome fora da lista fixa nunca é executado', async () => {
    const dir = scriptsDir({ 'rm.sh': 'echo executado > "$0.marca"; echo nao' });
    const r = await makeRunner(dir)('rm.sh' as ScriptName, [], env(), () => {}, 5_000);
    expect(r).toEqual({ code: 126, result: null });
    expect(fs.existsSync(path.join(dir, 'rm.sh.marca'))).toBe(false);
  });
});

describe('ambiente dos scripts', () => {
  const cfg = {
    token: 't'.repeat(40),
    pg: { host: 'db', port: '5432', user: 'u', password: 'pw-de-teste', database: 'd' },
    stateDir: '/estado',
    filesDir: '/ficheiros',
    appVersion: '0.4.0-alpha.0',
  } as AgentConfig;

  it('leva a ligação à base, o diretório de estado e as extras, e nunca o token do serviço', () => {
    const e = scriptEnv(cfg, { BACKUP_DIR: '/destino', KEEP_LAST: '14' });
    expect(e).toMatchObject({
      PGHOST: 'db',
      PGUSER: 'u',
      FILES_DIR: '/ficheiros',
      OPERATION_LOCK: '/estado/operation.lock',
      BACKUP_DIR: '/destino',
      KEEP_LAST: '14',
    });
    expect(JSON.stringify(e)).not.toContain(cfg.token);
  });
});
