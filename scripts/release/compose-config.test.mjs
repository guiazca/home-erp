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
    const checks = read(file)
      .split('\n')
      .filter((line) => /pg_isready/.test(line) && /test:/.test(line));
    assert.equal(checks.length, 1);
    assert.match(checks[0], /pg_isready -h 127\.0\.0\.1 /);
  });
}

/** Invariant I12: every container has resource limits (QA-001 SEC-004). */
test('deploy/compose.prod.yaml: every service has a memory and a process limit', () => {
  const services = read('deploy/compose.prod.yaml')
    .split(/^services:$/m)[1]
    .split(/^(?=\S)/m)[0]
    .split(/^(?=  [a-z][a-z-]*:$)/m)
    .filter((block) => /^  [a-z]/.test(block));
  const names = services.map((block) => block.trim().split(':')[0]);
  assert.deepEqual(names, ['postgres', 'api', 'backup-agent', 'web']);
  const missing = services.flatMap((block, index) =>
    ['mem_limit', 'pids_limit'].filter((key) => !new RegExp(`^    ${key}: \\S`, 'm').test(block)).map((key) => `${names[index]}: ${key}`),
  );
  assert.deepEqual(missing, []);
});

/**
 * BKP-014: without HOME_ERP_VERSION the Compose file silently chose the 0.2.0 images.
 * Every use of the variable must be required (no default) so that a missing value fails
 * the command instead of installing a stale release.
 */
test('deploy/compose.prod.yaml: HOME_ERP_VERSION is required wherever it is used', () => {
  const uses = read('deploy/compose.prod.yaml')
    .split('\n')
    .filter((line) => !/^\s*#/.test(line) && /HOME_ERP_VERSION/.test(line));
  assert.equal(uses.length, 4, `expected the api, web and backup-agent images plus the backup-agent variable: ${uses.join(' | ')}`);
  for (const line of uses) {
    assert.match(line, /\$\{HOME_ERP_VERSION:\?[^}]+\}/, line);
    assert.doesNotMatch(line, /HOME_ERP_VERSION:-/, line);
  }
});

/** Invariant I11: only the API leaves for the Internet, through its own network, and it can be cut. */
test('deploy/compose.prod.yaml: only the API is on the egress network, and it can be switched off', () => {
  const text = read('deploy/compose.prod.yaml');
  const networks = Object.fromEntries(
    text
      .split(/^services:$/m)[1]
      .split(/^(?=\S)/m)[0]
      .split(/^(?=  [a-z][a-z-]*:$)/m)
      .filter((block) => /^  [a-z]/.test(block))
      .map((block) => [block.trim().split(':')[0], /^    networks: \[(.*)\]$/m.exec(block)?.[1]]),
  );
  assert.deepEqual(networks, { postgres: 'backend', api: 'frontend, backend, egress', 'backup-agent': 'backend', web: 'edge, frontend' });
  const declared = text.split(/^networks:$/m)[1].split(/^(?=\S)/m)[0];
  assert.match(declared, /^  frontend:\n    internal: true$/m);
  assert.match(declared, /^  backend:\n    internal: true$/m);
  assert.match(declared, /^  egress:\n    internal: \$\{HOME_ERP_API_OFFLINE:-false\}$/m);
});

/** On by the owner's decision of 2026-12-29; the .env can still switch it off. The image knows where the tool and the files are. */
test('deploy: the video downloader is on by default and keeps its files in its own volume', () => {
  const compose = read('deploy/compose.prod.yaml');
  assert.match(compose, /^ {6}VIDEO_DOWNLOADS_WORKER: \$\{VIDEO_DOWNLOADS_WORKER:-on\}$/m);
  assert.match(compose, /^ {6}VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES: \$\{VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES:-[1-9]\d+\}$/m);
  assert.equal(compose.match(/^ {6}- videos:/gm)?.length, 1, 'only the API mounts the videos');
  assert.match(read('deploy/Dockerfile.api'), /VIDEO_DOWNLOADS_DIR=\/data\/videos/);
});
