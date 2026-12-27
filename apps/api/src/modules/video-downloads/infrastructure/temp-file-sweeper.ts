import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { selectTempFilesToRemove, type TempEntry } from '../domain/temp-cleanup';

export interface TempSweepOptions {
  /** Absolute directory where the downloader writes temporary files. */
  tempRoot: string;
  now: number;
  /** Files older than this are removed. Must be positive. */
  maxAgeMs: number;
  /** Paths still in use by a running or queued job; never removed. */
  activePaths: readonly string[];
}

/**
 * Removes old temporary files under `tempRoot`, using the domain rules in `selectTempFilesToRemove`.
 *
 * The walk never follows symbolic links and never leaves the root: a link is removed as a
 * directory entry only if the domain rules select it, and its target is never touched.
 * A missing root is not an error: there is nothing to clean. Returns the removed paths.
 */
export async function sweepTempFiles(options: TempSweepOptions): Promise<string[]> {
  const entries = await listFiles(options.tempRoot);
  const selected = selectTempFilesToRemove({
    tempRoot: options.tempRoot,
    entries,
    now: options.now,
    maxAgeMs: options.maxAgeMs,
    activePaths: options.activePaths,
  });

  for (const path of selected) {
    await rm(path, { force: true });
  }
  return selected;
}

async function listFiles(root: string): Promise<TempEntry[]> {
  const found: TempEntry[] = [];
  const pending = [root];

  while (pending.length > 0) {
    const dir = pending.pop() as string;
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isNotFound(error)) continue;
      throw error;
    }

    for (const name of names) {
      const path = join(dir, name);
      const info = await lstat(path);
      if (info.isSymbolicLink()) {
        found.push({ path, modifiedAt: info.mtimeMs });
      } else if (info.isDirectory()) {
        pending.push(path);
      } else if (info.isFile()) {
        found.push({ path, modifiedAt: info.mtimeMs });
      }
    }
  }

  return found;
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';
}
