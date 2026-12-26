import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, open, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { StoragePort, StoredBlobInfo } from './storage.port';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `.<key>.<random>.tmp`, the staging name of `put`. */
const STAGING = /^\.[0-9a-f-]{36}\.[0-9a-f-]{36}\.tmp$/i;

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
    const directory = join(this.root, householdId);
    await mkdir(directory, { recursive: true });
    // Written under a temporary name that `list` ignores (it lists UUID names only), then published
    // under the key with `link`, which fails if the key exists: stored originals are immutable. A crash
    // leaves at most a temporary file, never a partial blob under the key (senior review, IMP-R21).
    const staging = join(directory, `.${key}.${randomUUID()}.tmp`);
    let published = false;
    try {
      const file = await open(staging, 'wx', 0o600);
      try {
        await file.writeFile(data);
        // Synced before the caller stores a reference to it: after a power cut the reference
        // must not point to an empty or partial blob (senior review, 02 L3-08).
        await file.sync();
      } finally {
        await file.close();
      }
      await link(staging, target);
      published = true;
      // The directory entry itself must reach the disk before the reference is stored.
      const folder = await open(directory, 'r');
      try {
        await folder.sync();
      } finally {
        await folder.close();
      }
    } catch (error) {
      // Only a file this call published is removed: a key that already exists belongs to
      // someone else. The write error is the one to report, even if the removal fails too.
      if (published) await rm(target, { force: true }).catch(() => undefined);
      throw error;
    } finally {
      await rm(staging, { force: true }).catch(() => undefined);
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

  async removeAbandonedWrites(householdId: string, before: Date): Promise<number> {
    if (!UUID.test(householdId)) throw new Error('Invalid storage key.');
    const directory = join(this.root, householdId);
    let names: string[];
    try {
      names = await readdir(directory);
    } catch {
      return 0;
    }
    let removed = 0;
    for (const name of names) {
      // Only the temporary names `put` creates; anything else in the folder is left alone.
      if (!STAGING.test(name)) continue;
      const file = join(directory, name);
      try {
        if ((await stat(file)).mtime >= before) continue;
        await rm(file, { force: true });
        removed += 1;
      } catch (error) {
        // Gone meanwhile: nothing left to remove.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return removed;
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
