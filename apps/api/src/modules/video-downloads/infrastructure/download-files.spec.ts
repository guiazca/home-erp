import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDownloadFileStore } from './download-files';

const JOB_ID = '0190b0a0-0000-7000-8000-0000000000f1';

describe('createDownloadFileStore', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vd-files-'));
    await mkdir(join(root, 'done', JOB_ID), { recursive: true });
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it('finds, reads and removes the file of a job', async () => {
    await writeFile(join(root, 'done', JOB_ID, 'download.mp4'), 'video');
    const files = createDownloadFileStore(root);

    const file = await files.find(JOB_ID);
    expect(file).toMatchObject({ extension: '.mp4', bytes: 5 });
    expect(await text(file!.open())).toBe('video');

    await files.remove(JOB_ID);
    await files.remove(JOB_ID);
    expect(await files.find(JOB_ID)).toBeNull();
    expect(await readdir(join(root, 'done'))).toEqual([]);
  });

  it('never follows a link nor an id that is not one', async () => {
    await writeFile(join(root, 'secret.txt'), 'secret');
    await symlink(join(root, 'secret.txt'), join(root, 'done', JOB_ID, 'download.mp4'));
    const files = createDownloadFileStore(root);

    expect(await files.find(JOB_ID)).toBeNull();
    expect(await files.find('..')).toBeNull();
    await files.remove('..');
    expect(await readdir(root)).toEqual(['done', 'secret.txt']);
  });

  it('has no files when downloads are not configured', async () => {
    expect(await createDownloadFileStore(undefined).find(JOB_ID)).toBeNull();
  });
});
