// XCR-002: the backup version gate is silently skipped. Library defect, no API base URL.
//   node XCR-002.mjs <tree containing apps/backup-agent/src/compat.ts>   (git archive copy; Node >= 24)
// Same schema, coherent metadata, no acknowledgement; every backup below is, or may be,
// newer than the installation, so docs/operations/09 expects it not to pass silently.
// Exit: 1 defect present, 0 absent.
import { join, resolve } from 'node:path';
const { evaluateCompat } = await import(join(resolve(process.argv[2]), 'apps/backup-agent/src/compat.ts'));
const M = ['20261101_a'];
const check = (backup, installed) =>
  evaluateCompat({ backupMigrations: M, backupUnfinished: 0, liveMigrations: M, metadata: { migrations: M, appVersion: backup }, currentVersion: installed, ack: new Set() }).status;
if (check('9.9.9', '0.3.0') !== 'blocked') { console.log('control failed'); process.exit(2); }
let silent = 0;
for (const [b, i] of [['9.9.9', 'stable'], ['9.9.9', 'v0.3.0'], ['9.9.9', 'a'.repeat(40)], ['development', '0.3.0'], [null, '0.3.0'], ['0.4.0', '0.4.0-alpha.0'], ['0.4.0-beta.2', '0.4.0-beta.1']]) {
  const status = check(b, i);
  if (status === 'compatible') silent++;
  console.log(`backup=${b} installed=${i} -> ${status}`);
}
console.log(silent ? `PRESENT: ${silent} case(s) pass with no reason at all` : 'ABSENT');
process.exit(silent ? 1 : 0);
