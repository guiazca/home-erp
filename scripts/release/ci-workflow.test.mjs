// What ci.yml may leave unverified. There is no YAML parser among the
// dependencies, so these tests read the few constructs they need from the text.
// They cannot show how GitHub runs the workflow, only what the file asks for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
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
  assert.deepEqual(
    seen.map((c) => c.cancel),
    [false, false, false],
  );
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

// --- Release tests and documentation ----------------------------------------
// Some release tests read documentation (the skills, the defect catalogue,
// document 24, the changelog) and every one of those files is "only
// documentation" to ci-scope.sh. So these checks must not depend on the scope.
const steps = workflow
  .join('\n')
  .split(/\n(?=      - )/)
  .slice(1);

for (const [label, command] of [
  ['the release tests run', /node --test scripts\/release\/\*\.test\.mjs|pnpm test:release/],
  ['the release consistency check runs', /node scripts\/release\/check\.mjs|pnpm release:check/],
]) {
  test(`${label} on every change, documentation included`, () => {
    const at = steps.findIndex((step) => command.test(step));
    assert.ok(at >= 0, `a step: ${label}`);
    assert.doesNotMatch(steps[at], /^\s*(- )?if:/m);
    // Without an install, nothing before it may be skipped on its behalf.
    assert.doesNotMatch(steps[at], /\bpnpm\b/);
    const node = steps.findIndex((step) => step.includes('actions/setup-node@'));
    assert.ok(node >= 0 && node < at, 'Node is set up before');
    assert.doesNotMatch(steps[node], /^\s*(- )?if:/m);
  });
}

// Module specifiers a file loads: static imports (any quote, with or without `;`),
// side-effect imports, dynamic import() and require().
export function moduleSpecifiers(source) {
  const patterns = [
    /\bimport\s+(?:[\w*{}\s,$]+?\s+from\s+)?(['"])([^'"]+)\1/g,
    /\bexport\s+[\w*{}\s,$]+?\s+from\s+(['"])([^'"]+)\1/g,
    /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
    /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
  ];
  return patterns.flatMap((re) => [...source.matchAll(re)].map((m) => m[2]));
}

// That step has no install, so the release scripts may use only Node itself.
test('the release scripts and tests import nothing that needs an install', () => {
  const dir = join(ROOT, 'scripts/release');
  const foreign = readdirSync(dir)
    // This file is skipped: its own fixtures below are source text, not loaded modules.
    .filter((name) => name.endsWith('.mjs') && name !== 'ci-workflow.test.mjs')
    .flatMap((name) =>
      moduleSpecifiers(readFileSync(join(dir, name), 'utf8'))
        // Relative paths are files of this repository, not packages that need an install.
        .filter((source) => !source.startsWith('node:') && !source.startsWith('.'))
        .map((source) => `${name}: ${source}`),
    );
  assert.deepEqual(foreign, []);
});

test('the install check sees double-quoted, unterminated, dynamic and required modules', () => {
  assert.deepEqual(moduleSpecifiers('import x from "yaml";'), ['yaml']);
  assert.deepEqual(moduleSpecifiers("import { parse } from 'yaml'"), ['yaml']);
  assert.deepEqual(moduleSpecifiers("import 'side-effect'"), ['side-effect']);
  assert.deepEqual(moduleSpecifiers('const m = await import("dyn-pkg");'), ['dyn-pkg']);
  assert.deepEqual(moduleSpecifiers("const y = require('cjs-pkg');"), ['cjs-pkg']);
});

// --- #208: the backup-agent suite runs only when the scope asks for it ------
// Documentation-only changes must not start Docker. The scope decides (ci-scope.sh),
// and the verify job reads the same decision, so a skipped job is not reported as failed.
test('the backup-agent job runs only when the scope says the change touches the backup', () => {
  const at = workflow.indexOf('  backup:');
  assert.ok(at >= 0, 'the backup job');
  const end = workflow.indexOf('  verify:', at);
  const block = workflow.slice(at, end).join('\n');
  assert.ok(block.includes("needs.scope.outputs.backup == 'true'"), 'the backup job is gated by the scope');
  assert.doesNotMatch(block, /if: always\(\)/);
});

test('verify takes the backup decision from the scope, not a constant', () => {
  assert.ok(workflow.some((line) => line.includes('BACKUP_NEEDED: ${{ needs.scope.outputs.backup }}')));
  assert.ok(!workflow.some((line) => line.includes("BACKUP_NEEDED: 'true'")));
});
