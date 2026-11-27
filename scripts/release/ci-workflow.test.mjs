// What ci.yml may leave unverified. There is no YAML parser among the
// dependencies, so these tests read the few constructs they need from the text.
// They cannot show how GitHub runs the workflow, only what the file asks for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const workflow = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'));

// --- TST-009: concurrency ---------------------------------------------------
const setting = (name) => {
  const line = workflow.find((l) => l.startsWith(`  ${name}: `));
  assert.ok(line, `concurrency.${name}`);
  return line.slice(name.length + 4).trim();
};

// The operators used here (&&, ||, ==, !=, quoted strings, property access) mean
// the same in a GitHub expression and in JavaScript. An expression that needs
// anything else makes this test fail rather than pass.
const render = (template, github) =>
  template.replace(/\$\{\{(.*?)\}\}/g, (_, expression) => String(new Function('github', `return (${expression});`)(github)));

const run = (event_name, { ref = 'refs/heads/main', run_id, pr } = {}) => ({
  event_name,
  ref,
  run_id,
  sha: `sha-${run_id}`,
  workflow: 'CI',
  event: pr ? { pull_request: { number: pr } } : { pull_request: {} },
});
const concurrencyOf = (github) => ({
  group: render(setting('group'), github),
  cancel: render(setting('cancel-in-progress'), github) === 'true',
});

test('concurrency is declared once, for the whole workflow', () => {
  assert.equal(workflow.filter((line) => line.trim() === 'concurrency:').length, 1);
  assert.ok(workflow.includes('concurrency:'));
});

// A group shared by two runs is enough to lose one: even without
// cancel-in-progress, GitHub cancels the older PENDING run of a group.
test('a run on main never shares its group, so a newer one cancels neither a running nor a pending one', () => {
  const runs = [run('push', { run_id: 101 }), run('push', { run_id: 102 }), run('workflow_dispatch', { run_id: 103 })];
  const seen = runs.map(concurrencyOf);
  assert.equal(new Set(seen.map((c) => c.group)).size, runs.length, JSON.stringify(seen));
  assert.deepEqual(seen.map((c) => c.cancel), [false, false, false]);
});

test('a newer pull request run still cancels the superseded one, and only its own', () => {
  const [first, newer, other] = [
    run('pull_request', { ref: 'refs/pull/7/merge', run_id: 201, pr: 7 }),
    run('pull_request', { ref: 'refs/pull/7/merge', run_id: 202, pr: 7 }),
    run('pull_request', { ref: 'refs/pull/8/merge', run_id: 203, pr: 8 }),
  ].map(concurrencyOf);
  assert.equal(first.group, newer.group);
  assert.notEqual(first.group, other.group);
  assert.equal(newer.cancel, true);
});
