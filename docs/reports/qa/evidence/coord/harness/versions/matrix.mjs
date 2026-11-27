// QA-001: effect of the version strings on the restore guard, equal schema, valid metadata.
// usage: node matrix.mjs <repo>   (uses the backup-agent build of that checkout; read only)
import path from 'node:path';
const { evaluateCompat, compareVersions } = await import(path.resolve(process.argv[2], 'apps/backup-agent/dist/compat.js'));
const migs = ['0001_a', '0002_b'];
const run = (backup, installed) => {
  // mirrors compat-cli.ts: the literal "unknown" becomes null
  const norm = (v) => (v && v !== 'unknown' ? v : null);
  const r = evaluateCompat({ backupMigrations: migs, backupUnfinished: 0, liveMigrations: migs,
    metadata: { migrations: migs, appVersion: norm(backup) }, currentVersion: norm(installed), ack: new Set() });
  return { backup, installed, cmp: compareVersions(norm(backup), norm(installed)), status: r.status, codes: r.reasons.map((x) => x.code).join(',') || '-' };
};
const cases = [
  ['control: newer backup, both X.Y.Z', '9.9.9', '0.3.0'],
  ['control: same version', '0.3.0', '0.3.0'],
  ['control: older backup', '0.2.0', '0.3.0'],
  ['installed = channel tag "stable"', '9.9.9', 'stable'],
  ['installed = channel tag "development"', '9.9.9', 'development'],
  ['installed = commit sha tag', '9.9.9', '71db752404a268be9ce55989d43356cfb11eff9d'],
  ['installed = "latest"', '9.9.9', 'latest'],
  ['installed = "v0.3.0"', '9.9.9', 'v0.3.0'],
  ['installed = my test tag', '9.9.9', 'fix2-arm64'],
  ['installed unset (agent default "unknown")', '9.9.9', 'unknown'],
  ['installed empty string', '9.9.9', ''],
  ['backup recorded "stable"', 'stable', '0.3.0'],
  ['backup recorded "unknown"', 'unknown', '0.3.0'],
  ['backup recorded "v9.9.9"', 'v9.9.9', '0.3.0'],
  ['backup recorded garbage', 'abc', '0.3.0'],
  ['stable backup into its alpha', '0.4.0', '0.4.0-alpha.0'],
  ['stable backup into its beta', '1.0.0', '1.0.0-beta.1'],
  ['later beta into earlier beta', '1.0.0-beta.2', '1.0.0-beta.1'],
  ['trailing junk accepted as version', '9.9.9lixo', '0.3.0'],
  ['installed sha starting like a version', '9.9.9', '1.2.3abc'],
];
let silent = 0;
for (const [name, b, i] of cases) {
  const r = run(b, i);
  console.log(`${name.padEnd(42)} backup=${JSON.stringify(b).padEnd(15)} installed=${JSON.stringify(i.length > 18 ? i.slice(0, 12) + '…' : i).padEnd(17)} cmp=${String(r.cmp).padEnd(5)} -> ${r.status.padEnd(10)} ${r.codes}`);
}
