import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { AgentConfig } from './config';

/** Únicos programas que o serviço executa. Nunca vêm do cliente. */
export const SCRIPTS = ['backup.sh', 'verify-backup.sh', 'restore-isolated.sh', 'restore-live.sh'] as const;
export type ScriptName = (typeof SCRIPTS)[number];

export interface RunResult {
  code: number;
  /** Última linha `RESULT k=v …` emitida pelo script, se existir. */
  result: Record<string, string> | null;
}

export function scriptEnv(cfg: AgentConfig, extra: Record<string, string>): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/lib/postgresql/17/bin',
    LANG: 'C.UTF-8',
    TZ: process.env.TZ ?? 'UTC',
    HOME_ERP_MODE: 'direct',
    PGHOST: cfg.pg.host,
    PGPORT: cfg.pg.port,
    PGUSER: cfg.pg.user,
    PGPASSWORD: cfg.pg.password,
    PGDATABASE: cfg.pg.database,
    FILES_DIR: cfg.filesDir,
    OPERATION_LOCK: path.join(cfg.stateDir, 'operation.lock'),
    HOME_ERP_VERSION: cfg.appVersion,
    ...extra,
  };
}

export type Runner = (
  script: ScriptName,
  args: string[],
  env: NodeJS.ProcessEnv,
  onLine: (line: string) => void,
  timeoutMs: number,
) => Promise<RunResult>;

/** Exit code of a script that was killed. */
export const KILLED = 137;

/** Scripts that are running now, each in its own process group. */
const running = new Set<ChildProcess>();

/**
 * Stops every running script and waits for them, up to `graceMs`; then kills what is left.
 * The scripts run detached, so they would outlive the agent and the next start would recover
 * beside them (senior review, 02 L6-06). Returns when no script is left.
 */
export async function stopRunningScripts(graceMs = 10_000): Promise<void> {
  const signal = (child: ChildProcess, sig: NodeJS.Signals) => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, sig);
    } catch {
      /* já terminou */
    }
  };
  for (const child of running) signal(child, 'SIGTERM');
  const deadline = Date.now() + graceMs;
  while (running.size > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
  for (const child of running) signal(child, 'SIGKILL');
}

/** Executa um script da lista fixa, sem shell, com argumentos em vetor. */
export function makeRunner(scriptsDir: string): Runner {
  return (script, args, env, onLine, timeoutMs) =>
    new Promise<RunResult>((resolve) => {
      if (!SCRIPTS.includes(script)) {
        resolve({ code: 126, result: null });
        return;
      }
      const child = spawn('bash', [path.join(scriptsDir, script), ...args], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      running.add(child);
      let result: Record<string, string> | null = null;
      const timer = setTimeout(() => {
        onLine(`Tempo limite excedido (${(timeoutMs / 1000).toFixed(0)} s); a terminar o processo.`);
        try {
          if (child.pid) process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* já terminou */
        }
      }, timeoutMs);
      const handleLine = (line: string): void => {
        if (line.startsWith('RESULT ')) {
          result = Object.fromEntries(
            line
              .slice(7)
              .split(' ')
              // Only the first «=» separates key and value: a value may contain «=».
              .map((kv): [string, string] | null => {
                const eq = kv.indexOf('=');
                return eq > 0 ? [kv.slice(0, eq), kv.slice(eq + 1)] : null;
              })
              .filter((kv): kv is [string, string] => kv !== null),
          );
        } else if (line.trim()) onLine(line);
      };
      const feed = (buf: Buffer, tail: { v: string }): void => {
        tail.v += buf.toString('utf8');
        let nl: number;
        while ((nl = tail.v.indexOf('\n')) >= 0) {
          const line = tail.v.slice(0, nl);
          tail.v = tail.v.slice(nl + 1);
          handleLine(line);
        }
      };
      const out = { v: '' };
      const err = { v: '' };
      child.stdout.on('data', (b: Buffer) => feed(b, out));
      child.stderr.on('data', (b: Buffer) => feed(b, err));
      // The last line may have no line break: it is still output (an error message, typically).
      const flush = (): void => {
        for (const tail of [out, err]) {
          if (tail.v) handleLine(tail.v);
          tail.v = '';
        }
      };
      child.on('error', (e) => {
        clearTimeout(timer);
        running.delete(child);
        onLine(`Falha ao iniciar o script: ${e.message}`);
        resolve({ code: 127, result });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        running.delete(child);
        flush();
        // Killed (time limit or signal): its cleanup did not run, so it must never
        // read as 1, «failed before changing anything».
        resolve({ code: code ?? KILLED, result });
      });
    });
}
