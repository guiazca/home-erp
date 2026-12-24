import { execFile } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommandRunner } from './download.ts';

/**
 * Real command runner. Uses execFile with an argument array (no shell), a fixed
 * binary path from configuration, and a hard timeout that kills the process.
 */
export function createExecRunner(binaryPath: string): CommandRunner {
  return (args, timeoutMs) =>
    new Promise((resolve, reject) => {
      execFile(
        binaryPath,
        args,
        { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, windowsHide: true },
        (error, stdout) => {
          if (error === null) {
            resolve({ code: 0, stdout: String(stdout) });
            return;
          }
          if ((error as { killed?: boolean }).killed && (error as { signal?: string }).signal) {
            reject(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }));
            return;
          }
          if (typeof (error as { code?: unknown }).code === 'number') {
            resolve({ code: (error as { code: number }).code, stdout: String(stdout) });
            return;
          }
          reject(error);
        },
      );
    });
}

/** Creates a private, empty directory for one download. The caller removes it. */
export function createTempWorkDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'ihd-'));
}
