/**
 * Static checks of the Compose files of the product.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

/**
 * While PostgreSQL initialises a new volume it runs a temporary server that only
 * listens on the Unix socket: asked through it, "ready" comes while TCP, which
 * every client of this stack uses, is still refused (QA-001 CON-017).
 */
for (const file of ['compose.yaml', 'deploy/compose.prod.yaml']) {
  test(`${file}: PostgreSQL is reported ready only when it accepts TCP connections`, () => {
    const checks = read(file).split('\n').filter((line) => /pg_isready/.test(line) && /test:/.test(line));
    assert.equal(checks.length, 1);
    assert.match(checks[0], /pg_isready -h 127\.0\.0\.1 /);
  });
}
