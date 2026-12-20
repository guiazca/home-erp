/**
 * Static check of the Prisma configuration of the API.
 *
 * Prisma 7 removes the `prisma` block of package.json; it printed a deprecation
 * warning in every PostgreSQL integration run until the seed moved to
 * apps/api/prisma.config.ts (#108). This keeps the old block from coming back.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('apps/api/package.json has no prisma block (Prisma 7 removes it)', () => {
  assert.equal(JSON.parse(read('apps/api/package.json')).prisma, undefined);
});

test('apps/api/prisma.config.ts declares the seed and loads .env itself', () => {
  const config = read('apps/api/prisma.config.ts');
  assert.match(config, /seed:\s*'tsx prisma\/seed\.ts'/);
  assert.match(config, /process\.loadEnvFile\('\.env'\)/);
});
