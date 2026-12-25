import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
  const env = readFileSync(resolve(API_DIR, '.env'), 'utf8');
  const line = env.split('\n').find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('DATABASE_URL ausente em apps/api/.env.');
  // Prisma prefers a DATABASE_URL already exported in the shell over the file, so the guard
  // must check the value Prisma will really use, not only the one in the file.
  const fileValue = line.slice('DATABASE_URL='.length).trim().replace(/^"|"$/g, '');
  const value = process.env.DATABASE_URL ?? fileValue;
  assertDisposableDatabase(value, { ...process.env, NODE_ENV: process.env.NODE_ENV ?? envNodeEnv(env) });
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'reset', '--force', '--skip-seed'], {
    cwd: API_DIR,
    stdio: 'inherit',
  });
}
