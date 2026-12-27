import { mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sweepTempFiles } from './temp-file-sweeper';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-27T12:00:00Z');

async function setOld(path: string, ageHours: number): Promise<void> {
  const when = new Date(NOW - ageHours * HOUR);
  await utimes(path, when, when);
}

describe('sweepTempFiles', () => {
  let base: string;
  let root: string;

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), 'video-sweeper-'));
    root = join(base, 'tmp');
    await mkdir(join(root, 'ytdlp-abc'), { recursive: true });
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('removes old files inside the root, including nested ones, and keeps recent ones', async () => {
    const old = join(root, 'job-1.part');
    const nested = join(root, 'ytdlp-abc', 'video.mp4');
    const recent = join(root, 'job-2.part');
    await writeFile(old, 'x');
    await writeFile(nested, 'x');
    await writeFile(recent, 'x');
    await setOld(old, 30);
    await setOld(nested, 30);
    await setOld(recent, 1);

    const removed = await sweepTempFiles({ tempRoot: root, now: NOW, maxAgeMs: 24 * HOUR, activePaths: [] });

    expect(removed.sort()).toEqual([nested, old].sort());
    expect(await readdir(root)).toEqual(expect.arrayContaining(['job-2.part']));
    expect(await readdir(root)).not.toContain('job-1.part');
  });

  it('keeps files that belong to active jobs, however old', async () => {
    const active = join(root, 'job-active.part');
    await writeFile(active, 'x');
    await setOld(active, 100);

    const removed = await sweepTempFiles({
      tempRoot: root,
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [active],
    });

    expect(removed).toEqual([]);
    expect(await readdir(root)).toContain('job-active.part');
  });

  it('never follows a symlink that points outside the root', async () => {
    const outside = join(base, 'outside.txt');
    await writeFile(outside, 'keep me');
    await setOld(outside, 100);
    await symlink(outside, join(root, 'link.part'));

    const removed = await sweepTempFiles({ tempRoot: root, now: NOW, maxAgeMs: 24 * HOUR, activePaths: [] });

    expect(removed).toEqual([]);
    expect(await readdir(base)).toContain('outside.txt');
  });

  it('does nothing when the root does not exist', async () => {
    const removed = await sweepTempFiles({
      tempRoot: join(base, 'missing'),
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [],
    });
    expect(removed).toEqual([]);
  });

  it('refuses a relative root', async () => {
    await expect(sweepTempFiles({ tempRoot: 'relative/tmp', now: NOW, maxAgeMs: HOUR, activePaths: [] })).rejects.toThrow(
      'tempRoot must be an absolute path',
    );
  });
});
