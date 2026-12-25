import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { StoragePort, StoredBlobInfo } from './storage.port';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filesystem adapter. Physical names are server-generated UUIDs, never derived
 * from user input (invariant I10); both segments are validated so a crafted
 * value can never escape the root directory.
 */
export class FilesystemStorage implements StoragePort {
  constructor(private readonly root: string) {}

  private path(householdId: string, key: string): string {
    if (!UUID.test(householdId) || !UUID.test(key)) {
      throw new Error('Invalid storage key.');
    }
    return join(this.root, householdId, key);
  }

  async put(householdId: string, key: string, data: Buffer): Promise<void> {
    const target = this.path(householdId, key);
    await mkdir(join(this.root, householdId), { recursive: true });
    // 'wx' fails if the file exists: stored originals are immutable.
    const file = await open(target, 'wx', 0o600);
    try {
      try {
        await file.writeFile(data);
        // Synced before the caller stores a reference to it: after a power cut the reference
        // must not point to an empty or partial blob (senior review, 02 L3-08).
        await file.sync();
      } finally {
        await file.close();
      }
    } catch (error) {
      // This call created the file, and nothing refers to it before `put`
      // returns: a partial one (full disk) must not stay behind. The write
      // error is the one to report, even if the removal fails too.
      await rm(target, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async get(householdId: string, key: string): Promise<Buffer> {
    return readFile(this.path(householdId, key));
  }

  async delete(householdId: string, key: string): Promise<void> {
    await rm(this.path(householdId, key), { force: true });
  }

  async exists(householdId: string, key: string): Promise<boolean> {
    try {
      await stat(this.path(householdId, key));
      return true;
    } catch {
      return false;
    }
  }

  async checksum(householdId: string, key: string): Promise<string> {
    return createHash('sha256')
      .update(await this.get(householdId, key))
      .digest('hex');
  }

  async list(householdId: string): Promise<StoredBlobInfo[]> {
    if (!UUID.test(householdId)) throw new Error('Invalid storage key.');
    const directory = join(this.root, householdId);
    let names: string[];
    try {
      names = await readdir(directory);
    } catch {
      return [];
    }
    const blobs: StoredBlobInfo[] = [];
    for (const key of names) {
      // Only server-generated names are blobs. The collector deletes what this lists,
      // so a file someone else left in the folder must not be listed.
      if (!UUID.test(key)) continue;
      let info;
      try {
        info = await stat(join(directory, key));
      } catch (error) {
        // Removed between readdir and stat, or a dangling link: not a blob any more.
        // One such entry must not abort the listing of the rest.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (info.isFile()) blobs.push({ key, modifiedAt: info.mtime });
    }
    return blobs;
  }
}
