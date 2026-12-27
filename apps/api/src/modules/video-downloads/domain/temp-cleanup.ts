import { posix } from 'node:path';

/** A file found in the temporary area, with its last modification time in epoch milliseconds. */
export interface TempEntry {
  path: string;
  modifiedAt: number;
}

export interface TempCleanupInput {
  /** Absolute directory where the application writes temporary files. */
  tempRoot: string;
  entries: readonly TempEntry[];
  now: number;
  /** Files older than this are candidates for removal. Must be positive. */
  maxAgeMs: number;
  /** Files or directories still in use by a running or queued job; neither they nor their contents are removed. */
  activePaths: readonly string[];
}

/**
 * Decides which temporary files may be removed. Pure: it does not touch the filesystem.
 *
 * Only paths strictly inside `tempRoot` after normalisation are ever selected, so a path that
 * escapes the root through `..` or a sibling directory with the same prefix is refused.
 */
export function selectTempFilesToRemove(input: TempCleanupInput): string[] {
  if (!posix.isAbsolute(input.tempRoot)) {
    throw new Error('tempRoot must be an absolute path');
  }
  if (!(input.maxAgeMs > 0)) {
    throw new Error('maxAgeMs must be a positive number');
  }

  const root = posix.normalize(input.tempRoot).replace(/\/+$/, '');
  const prefix = `${root}/`;
  const active = input.activePaths.map((p) => posix.normalize(p).replace(/\/+$/, ''));
  const selected: string[] = [];

  for (const entry of input.entries) {
    const normalised = posix.normalize(entry.path);
    if (!normalised.startsWith(prefix) || normalised === prefix) continue;
    if (active.some((path) => normalised === path || normalised.startsWith(`${path}/`))) continue;
    if (input.now - entry.modifiedAt < input.maxAgeMs) continue;
    selected.push(normalised);
  }

  return selected;
}
