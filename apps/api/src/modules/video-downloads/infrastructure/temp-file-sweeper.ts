import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Empties the temporary area at boot, when this process has no download yet: everything in it was
 * left by an attempt that stopped. `rm` removes a symbolic link itself, never what it points to.
 */
export async function emptyTempDir(tempRoot: string): Promise<void> {
  const names = await readdir(tempRoot).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const name of names) await rm(join(tempRoot, name), { recursive: true, force: true });
}
