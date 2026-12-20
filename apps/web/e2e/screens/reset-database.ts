import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const API_DIR = fileURLToPath(new URL('../../../api', import.meta.url));

/**
 * Empties the development database before a screen test, without the demo seed.
 *
 * It refuses to run unless DATABASE_URL points at this machine and the
 * environment is not production. It never prints the URL: it contains a password.
 */
export function resetDevelopmentDatabase(): void {
  const env = readFileSync(resolve(API_DIR, '.env'), 'utf8');
  const line = env.split('\n').find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('DATABASE_URL ausente em apps/api/.env.');
  const value = line.slice('DATABASE_URL='.length).trim().replace(/^"|"$/g, '');
  let host: string;
  try {
    host = new URL(value).hostname;
  } catch {
    throw new Error('DATABASE_URL inválido em apps/api/.env.');
  }
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error('Recusado: o reset só corre numa base local de desenvolvimento.');
  }
  if (process.env.NODE_ENV === 'production' || /^NODE_ENV=production$/m.test(env)) {
    throw new Error('Recusado: o reset não corre em produção.');
  }
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'reset', '--force', '--skip-seed'], {
    cwd: API_DIR,
    stdio: 'inherit',
  });
}
