// Runs the REAL version gate: (a) compat.ts from `git archive 71db752` (Node type stripping),
// (b) the built compat-cli.js (copy), same schema, coherent metadata, no acknowledgement.
// Usage: node compat-matrix.mjs <partb-dir>
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
const D = process.argv[2];
const { evaluateCompat, compareVersions } = await import(join(D, 'src/apps/backup-agent/src/compat.ts'));
const M = ['20261101_a', '20261102_b'];
const w = join(D, 'work'); mkdirSync(w, { recursive: true });
writeFileSync(join(w, 'mig'), M.join('\n') + '\n');
const run = (backup, installed) => {
  const lib = evaluateCompat({ backupMigrations: M, backupUnfinished: 0, liveMigrations: M, metadata: { migrations: M, appVersion: backup }, currentVersion: installed, ack: new Set() });
  const c = spawnSync('node', [join(D, 'dist/compat-cli.js'), '--backup-migrations', join(w, 'mig'), '--backup-unfinished', '0', '--live-migrations', join(w, 'mig'), '--metadata', join(w, 'mig'), '--backup-version', backup ?? 'unknown', '--current-version', installed ?? 'unknown', '--ack', ''], { encoding: 'utf8', timeout: 20_000 });
  return { backup, installed, cmp: compareVersions(backup, installed), lib: lib.reasons.map((r) => r.code).join() || '-', cliExit: c.status, cli: c.stdout.trim().split('\n').pop() };
};
const sha = 'a'.repeat(4) + '1b2c3d4e'.repeat(4) + 'beef';
const groups = {
  'installed value varies; backup = 9.9.9 (newer than anything)': [
    '0.3.0', '1.0.0', '0.4.0-alpha.0', '0.4.0-alpha.7', '0.4.0-beta.2', '0.3.0+build.5', '0.3.0-test', '0.3.0abc', '0.3.0.1',
    'stable', 'beta', 'development', 'latest', 'v0.3.0', 'unknown', '', null, '0.3', ' 0.3.0', sha, '71db752' + '0'.repeat(33), 'sha-71db752', 'local',
  ].map((i) => ['9.9.9', i]),
  'backup value varies; installed = 0.3.0': ['9.9.9', '9.9.9-beta.1', 'stable', 'development', 'v9.9.9', 'unknown', null, sha].map((b) => [b, '0.3.0']),
  'same X.Y.Z, pre-release differs (semver: backup is newer)': [
    ['0.4.0', '0.4.0-alpha.0'], ['0.4.0', '0.4.0-beta.2'], ['0.4.0-beta.2', '0.4.0-beta.1'], ['0.4.0-beta.1', '0.4.0-alpha.9'], ['0.4.0-alpha.12', '0.4.0-alpha.3'],
  ],
  'identical mobile tag on both sides': [['stable', 'stable'], ['development', 'development']],
};
const out = {};
for (const [g, cases] of Object.entries(groups)) {
  console.log('\n## ' + g);
  out[g] = cases.map(([b, i]) => run(b, i));
  for (const r of out[g]) console.log(`backup=${JSON.stringify(r.backup)} installed=${JSON.stringify(r.installed)} cmp=${r.cmp} lib=${r.lib} cliExit=${r.cliExit} ${r.cli}`);
}
writeFileSync(join(D, 'matrix.json'), JSON.stringify(out, null, 1));
