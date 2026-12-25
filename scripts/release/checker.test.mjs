// Senior review L14-01: a check written with a callback compared undefined with undefined and always passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './packages.mjs';

const CLIENT = pathToFileURL(join(ROOT, 'scripts/lib/client.mjs')).href;

/** Runs one check in its own process, since done() exits. */
const run = (call) =>
  spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { createChecker } from ${JSON.stringify(CLIENT)}; const t = createChecker('x'); ${call}; t.done();`,
    ],
    { encoding: 'utf8' },
  );

test('equal values pass and different values fail', () => {
  assert.equal(run("t.check('same', [1, 'a'], [1, 'a'])").status, 0);
  assert.equal(run("t.check('different', 1, 2)").status, 1);
});

test('a check without the obtained value, or with a callback, stops the run instead of passing', () => {
  for (const call of ["t.check('callback', () => false)", "t.check('missing', undefined)", "t.check('function', 1, () => 1)"]) {
    const r = run(call);
    assert.notEqual(r.status, 0, call);
    assert.match(r.stderr, /needs the two values to compare/, call);
  }
});
