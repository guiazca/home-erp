import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * BKP-015: one destructive or large operation at a time, across processes.
 *
 * Replaces the earlier placeholders (`expect(true).toBe(true)`), which reported coverage that
 * did not exist (senior review L6-03). These tests run the real `lock_operation` from
 * deploy/scripts/lib.sh against a real lock file and a real `flock` holder.
 *
 * BKP-021 (unique restore names) is not covered here: its checks live in restore-live.sh and need
 * a live PostgreSQL to exercise. That gap is recorded in the review, not hidden by a placeholder.
 */

const LIB = path.resolve(__dirname, '../../../deploy/scripts/lib.sh');
const HAS_FLOCK = (() => {
  try {
    execFileSync('flock', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!HAS_FLOCK)('BKP-015: lock_operation across processes', () => {
  let dir: string;
  let lock: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
    lock = path.join(dir, 'operation.lock');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Runs lock_operation in a fresh bash, the way a restore script does. */
  function runLock(): { status: number; stderr: string } {
    try {
      execFileSync('bash', ['-c', `source "${LIB}"; lock_operation; echo acquired`], {
        env: { PATH: process.env.PATH, OPERATION_LOCK: lock },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { status: 0, stderr: '' };
    } catch (err) {
      const e = err as { status: number; stderr: Buffer };
      return { status: e.status, stderr: e.stderr.toString() };
    }
  }

  it('creates the lock file with owner-only permissions when it does not exist', () => {
    expect(runLock().status).toBe(0);
    expect(fs.statSync(lock).mode & 0o777).toBe(0o600);
  });

  it('refuses a second operation while another process holds the lock, with exit code 75', async () => {
    const holder = spawn('flock', ['-x', lock, '-c', 'sleep 3']);
    // Give the holder time to take the lock before the second process asks for it.
    await new Promise((r) => setTimeout(r, 300));
    try {
      const second = runLock();
      expect(second.status).toBe(75);
      expect(second.stderr).toMatch(/já existe outra operação/);
    } finally {
      holder.kill();
    }
  });

  it('releases the lock when the holder exits, so the next operation can run', async () => {
    const holder = spawn('flock', ['-x', lock, '-c', 'sleep 0.2']);
    await new Promise<void>((resolve) => holder.on('exit', () => resolve()));
    expect(runLock().status).toBe(0);
  });

  it('a script that already holds the lock (HOME_ERP_LOCK_HELD=1) does not take it again', () => {
    // restore-full.sh holds the lock for the whole recovery and calls scripts that must not
    // deadlock on it.
    fs.writeFileSync(lock, '');
    const out = execFileSync('bash', ['-c', `source "${LIB}"; lock_operation; echo nested-ok`], {
      env: { PATH: process.env.PATH, OPERATION_LOCK: lock, HOME_ERP_LOCK_HELD: '1' },
      encoding: 'utf8',
    });
    expect(out).toContain('nested-ok');
  });
});
