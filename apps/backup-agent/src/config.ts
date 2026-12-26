import path from 'node:path';

export interface Destination {
  id: string;
  path: string;
}

export interface AgentConfig {
  host: string;
  port: number;
  token: string;
  destinations: Destination[];
  stateDir: string;
  scriptsDir: string;
  filesDir: string;
  /** Ficheiro-bandeira lido pela API (montado só-leitura) para bloquear pedidos. */
  maintenanceFile: string;
  pg: { host: string; port: string; user: string; password: string; database: string };
  /** Recusa destinos que não sejam um ponto de montagem (senão o backup ficaria no contentor). */
  requireMount: boolean;
  appVersion: string;
  /** Tempo que a bandeira de manutenção se mantém depois do restauro, para a API a observar e reiniciar as ligações. */
  maintenanceSettleMs: number;
  /** A API, para confirmar que não há escritas em curso antes de um restauro. */
  apiUrl: string;
  /** Quanto tempo se espera por essa confirmação antes de desistir sem alterar nada. */
  drainTimeoutMs: number;
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * `BACKUP_DESTINATIONS="id=/caminho,id2=/outro"`. É a ÚNICA fonte de caminhos
 * onde o serviço escreve; a interface só escolhe um `id`, nunca um caminho.
 */
export function parseDestinations(raw: string | undefined): Destination[] {
  if (!raw || !raw.trim()) throw new Error('BACKUP_DESTINATIONS em falta (ex.: default=/backups/default).');
  const seen = new Set<string>();
  return raw.split(',').map((entry) => {
    const eq = entry.indexOf('=');
    if (eq < 1) throw new Error(`Destino inválido: «${entry.trim()}» (esperado id=/caminho).`);
    const id = entry.slice(0, eq).trim();
    const p = entry.slice(eq + 1).trim();
    if (!ID_RE.test(id)) throw new Error(`Identificador de destino inválido: «${id}».`);
    if (seen.has(id)) throw new Error(`Identificador de destino repetido: «${id}».`);
    if (!path.isAbsolute(p) || p.split('/').includes('..') || path.normalize(p) !== p.replace(/\/+$/, '') || p === '/') {
      throw new Error(`Caminho de destino inválido para «${id}»: tem de ser absoluto, normalizado e diferente de «/».`);
    }
    seen.add(id);
    return { id, path: path.normalize(p) };
  });
}

/** A number from the environment, or a clear startup error: a typo must not become NaN. */
function numberFrom(name: string, raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) throw new Error(`${name} inválido: «${raw}».`);
  return value;
}

/** A value that is not a positive number would make the wait endless or empty: refuse it at start-up. */
function positive(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} inválido: «${raw}».`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const token = env.BACKUP_AGENT_TOKEN ?? '';
  if (token.length < 32) throw new Error('BACKUP_AGENT_TOKEN em falta ou com menos de 32 caracteres.');
  const need = (name: string): string => {
    const v = env[name];
    if (!v) throw new Error(`Variável em falta: ${name}.`);
    return v;
  };
  return {
    host: env.BACKUP_AGENT_HOST ?? '0.0.0.0',
    port: numberFrom('BACKUP_AGENT_PORT', env.BACKUP_AGENT_PORT, 4444, 1),
    token,
    destinations: parseDestinations(env.BACKUP_DESTINATIONS),
    stateDir: env.BACKUP_STATE_DIR ?? '/data/agent',
    scriptsDir: env.BACKUP_SCRIPTS_DIR ?? '/opt/home-erp/scripts',
    filesDir: env.FILES_DIR ?? '/data/files',
    maintenanceFile: env.MAINTENANCE_FILE ?? path.join(env.BACKUP_STATE_DIR ?? '/data/agent', 'maintenance.json'),
    pg: {
      host: env.POSTGRES_HOST ?? 'postgres',
      port: env.POSTGRES_PORT ?? '5432',
      user: need('POSTGRES_USER'),
      password: need('POSTGRES_PASSWORD'),
      database: need('POSTGRES_DB'),
    },
    requireMount: env.BACKUP_REQUIRE_MOUNT !== 'false',
    appVersion: env.HOME_ERP_VERSION ?? 'unknown',
    maintenanceSettleMs: numberFrom('MAINTENANCE_SETTLE_MS', env.MAINTENANCE_SETTLE_MS, 3000, 0),
    apiUrl: (env.BACKUP_API_URL || 'http://api:3333').replace(/\/+$/, ''),
    drainTimeoutMs: positive('MAINTENANCE_DRAIN_TIMEOUT_MS', env.MAINTENANCE_DRAIN_TIMEOUT_MS, 60_000),
  };
}
