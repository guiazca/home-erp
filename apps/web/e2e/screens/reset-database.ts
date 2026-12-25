import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { assertDisposableDatabase } from './database-guard';

function envNodeEnv(env: string): string | undefined {
  return /^NODE_ENV=production$/m.test(env) ? 'production' : undefined;
}

const API_DIR = fileURLToPath(new URL('../../../api', import.meta.url));

/**
 * Empties the development database before a screen test, without the demo seed.
 *
 * It refuses to run unless the database is disposable (see database-guard.ts).
 * It never prints the URL: it contains a password.
 */
export function resetDevelopmentDatabase(): void {
  // The URL Prisma will use: an exported DATABASE_URL wins over apps/api/.env, as in Prisma itself.
  // The file is only read when no variable is set, so a missing file is fine in that case.
  const envFile = resolve(API_DIR, '.env');
  const env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  const line = env.split('\n').find((l) => l.startsWith('DATABASE_URL='));
  const fileValue = line?.slice('DATABASE_URL='.length).trim().replace(/^"|"$/g, '');
  const value = process.env.DATABASE_URL ?? fileValue;
  if (!value) throw new Error('DATABASE_URL ausente: exporte-o ou defina-o em apps/api/.env.');
  assertDisposableDatabase(value, { ...process.env, NODE_ENV: process.env.NODE_ENV ?? envNodeEnv(env) });
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'reset', '--force', '--skip-seed'], {
    cwd: API_DIR,
    stdio: 'inherit',
  });
}
