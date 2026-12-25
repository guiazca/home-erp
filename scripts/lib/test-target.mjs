// Guards for tests that write to, or delete from, a target named by the operator.
import fs from 'node:fs';
import path from 'node:path';

/** Left in the directory by the first run, so that a later run recognises its own sets. */
export const TEST_DIR_MARKER = '.home-erp-test-backups';

/**
 * Refuses a backup directory that is not clearly a test one: the retention checks delete sets
 * from it (senior review L13-01). Its real path must have a component starting with
 * `home-erp-test`, and it must be empty or carry the marker of an earlier run.
 * Returns the real path, and leaves the marker in place.
 */
export function claimTestBackupDir(dir) {
  let real;
  try {
    real = fs.realpathSync(dir);
  } catch {
    throw new Error(`BACKUP_HOST_DIR não existe: ${dir}`);
  }
  if (!real.split(path.sep).some((part) => part.startsWith('home-erp-test')))
    throw new Error(`BACKUP_HOST_DIR tem de estar numa pasta cujo nome comece por home-erp-test (é ${real}).`);
  const entries = fs.readdirSync(real);
  if (entries.length > 0 && !entries.includes(TEST_DIR_MARKER))
    throw new Error(`BACKUP_HOST_DIR já tem conteúdo que este teste não criou (${real}): use uma pasta vazia.`);
  fs.writeFileSync(path.join(real, TEST_DIR_MARKER), 'Pasta de testes de backup: o conteúdo pode ser apagado.\n');
  return real;
}

/** curl exit codes for «no connection»: name not resolved, refused, timed out. */
const NO_CONNECTION = [6, 7, 28];

/**
 * Reads the result of `docker exec … curl -w '%{http_code}'`. «unreachable» needs proof that curl ran and
 * could not connect; a probe that did not run (stopped container, no curl) is an error, never a pass (L13-02).
 */
export function probeOutcome({ status, stdout, stderr }) {
  const code = (stdout ?? '').trim();
  if (status === 0 && /^[1-5]\d\d$/.test(code)) return code;
  if (NO_CONNECTION.includes(status) && code === '000') return 'unreachable';
  return `probe did not run (exit ${status}): ${(stderr ?? '').trim()}`;
}
