import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { createExecRunner, createTempWorkDir } from './exec-runner.ts';

// The node binary itself stands in for yt-dlp: no shell, real child process, real exit codes.
const node = process.execPath;

test('createExecRunner resolves with the exit code and stdout of the process', async () => {
  const run = createExecRunner(node);
  const result = await run(['-e', "process.stdout.write('ok'); process.exit(0)"], 10_000);
  assert.deepEqual(result, { code: 0, stdout: 'ok' });
});

test('createExecRunner resolves (does not reject) with a non-zero exit code', async () => {
  const run = createExecRunner(node);
  const result = await run(['-e', 'process.exit(3)'], 10_000);
  assert.equal(result.code, 3);
});

test('createExecRunner rejects with ETIMEDOUT when the process outlives the timeout', async () => {
  const run = createExecRunner(node);
  await assert.rejects(run(['-e', 'setTimeout(() => {}, 30_000)'], 200), (error: { code?: string }) => error.code === 'ETIMEDOUT');
});

test('createTempWorkDir creates a private empty directory', async () => {
  const dir = await createTempWorkDir();
  try {
    const info = await stat(dir);
    assert.ok(info.isDirectory());
  } finally {
    const { rm } = await import('node:fs/promises');
    await rm(dir, { recursive: true, force: true });
  }
});
