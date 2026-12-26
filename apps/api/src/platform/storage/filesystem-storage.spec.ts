import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { FilesystemStorage } from './filesystem-storage';

describe('FilesystemStorage', () => {
  let dir: string;
  let storage: FilesystemStorage;
  const household = randomUUID();

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'home-erp-storage-'));
    storage = new FilesystemStorage(dir);
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('stores, reads, checksums and deletes a blob', async () => {
    const key = randomUUID();
    const data = Buffer.from('synthetic;statement');
    await storage.put(household, key, data);
    expect(await storage.exists(household, key)).toBe(true);
    expect((await storage.get(household, key)).equals(data)).toBe(true);
    expect(await storage.checksum(household, key)).toBe(createHash('sha256').update(data).digest('hex'));
    await storage.delete(household, key);
    expect(await storage.exists(household, key)).toBe(false);
  });

  it('removes abandoned temporary files, and only those (FIN-039)', async () => {
    const key = randomUUID();
    await storage.put(household, key, Buffer.from('a'));
    const abandoned = join(dir, household, `.${randomUUID()}.${randomUUID()}.tmp`);
    const foreign = join(dir, household, 'notes.tmp');
    await writeFile(abandoned, 'partial');
    await writeFile(foreign, 'x');
    expect(await storage.removeAbandonedWrites(household, new Date(Date.now() - 60_000))).toBe(0);
    expect(await storage.removeAbandonedWrites(household, new Date(Date.now() + 60_000))).toBe(1);
    expect((await readdir(join(dir, household))).sort()).toEqual([key, 'notes.tmp'].sort());
  });

  it('never overwrites a stored original', async () => {
    const key = randomUUID();
    await storage.put(household, key, Buffer.from('a'));
    await expect(storage.put(household, key, Buffer.from('b'))).rejects.toThrow();
    expect((await storage.get(household, key)).toString()).toBe('a');
  });

  it('leaves no file behind when the write fails part way', async () => {
    const key = randomUUID();
    const failure = Object.assign(new Error('no space left on device'), {
      code: 'ENOSPC',
    });
    // A real write that stops after its first chunk, as on a full disk.
    async function* interrupted() {
      yield Buffer.from('synthetic;statement');
      await Promise.reject(failure);
    }

    await expect(storage.put(household, key, interrupted() as unknown as Buffer)).rejects.toBe(failure);
    expect(await storage.exists(household, key)).toBe(false);
  });

  it('isolates households: same key under another household is not found', async () => {
    const key = randomUUID();
    await storage.put(household, key, Buffer.from('a'));
    expect(await storage.exists(randomUUID(), key)).toBe(false);
  });

  it('rejects keys that are not UUIDs (path traversal)', async () => {
    await expect(storage.put(household, '../evil', Buffer.from('x'))).rejects.toThrow();
    await expect(storage.get('..', randomUUID())).rejects.toThrow();
  });

  it('lists the blobs of one household with their modification time', async () => {
    const key = randomUUID();
    await storage.put(household, key, Buffer.from('x'));
    await storage.put(randomUUID(), randomUUID(), Buffer.from('other household'));
    const listed = await storage.list(household);
    expect(listed.map((b) => b.key)).toEqual([key]);
    expect(listed[0]!.modifiedAt).toBeInstanceOf(Date);
  });

  it('lists nothing for a household without files', async () => {
    expect(await storage.list(randomUUID())).toEqual([]);
  });

  it('lists only keys the system generated, never a file it did not write', async () => {
    // Finder or another tool can leave files in the folder (e.g. .DS_Store on macOS).
    // The collector deletes what the listing returns, so a stray file must not be listed.
    const key = randomUUID();
    await storage.put(household, key, Buffer.from('x'));
    await writeFile(join(dir, household, '.DS_Store'), 'stray');
    expect((await storage.list(household)).map((b) => b.key)).toEqual([key]);
  });

  it('still lists the other blobs when one disappears during the listing', async () => {
    // A dangling link is listed by readdir but cannot be stat'ed: the same failure as a
    // file removed between the two calls. One such file must not abort the whole listing.
    const key = randomUUID();
    await storage.put(household, key, Buffer.from('x'));
    await symlink(join(dir, 'does-not-exist'), join(dir, household, randomUUID()));
    expect((await storage.list(household)).map((b) => b.key)).toEqual([key]);
  });
});
