import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyTempDir } from './temp-file-sweeper';

describe('emptyTempDir', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vd-sweep-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('removes every file and directory, however recent, and never follows a link', async () => {
    const temp = join(root, 'tmp');
    await mkdir(join(temp, 'ytdlp-a'), { recursive: true });
    await writeFile(join(temp, 'ytdlp-a', 'download.part'), 'x');
    await mkdir(join(root, 'kept'));
    await writeFile(join(root, 'kept', 'video.mp4'), 'x');
    await symlink(join(root, 'kept'), join(temp, 'link'));

    await emptyTempDir(temp);

    expect(await readdir(temp)).toEqual([]);
    expect(await readdir(join(root, 'kept'))).toEqual(['video.mp4']);
  });

  it('does nothing when the directory does not exist', async () => {
    await expect(emptyTempDir(join(root, 'missing'))).resolves.toBeUndefined();
  });
});
