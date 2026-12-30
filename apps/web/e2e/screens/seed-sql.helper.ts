import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertDisposableDatabase } from './database-guard';

const API_DIR = fileURLToPath(new URL('../../../api', import.meta.url));

/**
 * Writes the starting state of a screen test directly in the development database.
 * Only for what no screen or route can create here, because it comes from an outside service
 * (a store, a mailbox, a video site). Synthetic data only; the behaviour under test is done in the UI.
 *
 * It refuses to run unless the database is disposable, as the reset does.
 */
export function seedSql(sql: string): void {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL ausente: exporte-o para semear a base de testes.');
  assertDisposableDatabase(url, process.env);
  execFileSync('pnpm', ['exec', 'prisma', 'db', 'execute', '--stdin', '--schema', 'prisma'], {
    cwd: API_DIR,
    input: sql,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
}

/** The only household of a test database that has just been reset. */
export const HOUSEHOLD = '(SELECT id FROM core.households LIMIT 1)';
