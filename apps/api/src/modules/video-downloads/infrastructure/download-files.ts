import { createReadStream } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { DownloadFileStore, StoredDownload } from '../application/job-service';
import { DONE_SUBDIR } from './ytdlp-adapter';

const JOB_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Finished files under `done/<job id>/`. The path comes only from the id of the job, never from
 * a title or an address. Without a root (worker off) there are no files.
 */
export function createDownloadFileStore(outputRoot: string | undefined): DownloadFileStore {
  const dirOf = (jobId: string): string | null =>
    outputRoot !== undefined && JOB_ID.test(jobId) ? join(outputRoot, DONE_SUBDIR, jobId) : null;

  return {
    async find(jobId): Promise<StoredDownload | null> {
      const dir = dirOf(jobId);
      if (!dir) return null;
      const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      let largest: { path: string; bytes: number } | null = null;
      for (const name of names) {
        const path = join(dir, name);
        const info = await lstat(path);
        if (info.isFile() && (!largest || info.size > largest.bytes)) largest = { path, bytes: info.size };
      }
      if (!largest) return null;
      const { path, bytes } = largest;
      return { extension: extname(path), bytes, open: () => createReadStream(path) };
    },
    async jobIds(): Promise<ReadonlySet<string>> {
      if (outputRoot === undefined) return new Set();
      // A finished directory is renamed into place with its file, so its name is enough.
      const names = await readdir(join(outputRoot, DONE_SUBDIR)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      return new Set(names.filter((name) => JOB_ID.test(name)));
    },
    async remove(jobId): Promise<void> {
      const dir = dirOf(jobId);
      if (dir) await rm(dir, { recursive: true, force: true });
    },
  };
}
