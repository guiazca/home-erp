import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { open } from 'node:fs/promises';
import { FilesystemStorage } from './filesystem-storage';

// The adapter imports `open` by name, so the spy has to sit on the module itself.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, open: vi.fn(actual.open) };
});

const H = '00000000-0000-4000-8000-00000000000a';
const KEY = '00000000-0000-4000-8000-0000000000c1';

describe('filesystem storage durability (senior review, 02 L3-08)', () => {
  it('syncs the blob to disk before it is closed, so a reference never points to an empty or partial file after a power cut', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'blob-'));
    const order: string[] = [];
    const realOpen = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).open;
    vi.mocked(open).mockImplementation(async (...args: Parameters<typeof realOpen>) => {
      const handle = await realOpen(...args);
      const realSync = handle.sync.bind(handle);
      const realClose = handle.close.bind(handle);
      handle.sync = async () => {
        order.push('sync');
        await realSync();
      };
      handle.close = async () => {
        order.push('close');
        await realClose();
      };
      return handle;
    });
    await new FilesystemStorage(root).put(H, KEY, Buffer.from('conteúdo'));
    vi.mocked(open).mockReset();
    expect(order.slice(0, 2)).toEqual(['sync', 'close']);
  });

  it('writes through a temporary name and never opens the final name for writing, so a crash leaves no partial blob under the key (senior review, IMP-R21)', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'blob-'));
    vi.mocked(open).mockReset();
    const realOpen = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).open;
    const openedNames: string[] = [];
    vi.mocked(open).mockImplementation(async (...args: Parameters<typeof realOpen>) => {
      openedNames.push(String(args[0]));
      return realOpen(...args);
    });
    try {
      await new FilesystemStorage(root).put(H, KEY, Buffer.from('conteúdo'));
    } finally {
      vi.mocked(open).mockReset();
    }
    const finalPath = path.join(root, H, KEY);
    expect(openedNames.some((name) => name.endsWith('.tmp'))).toBe(true);
    expect(openedNames).not.toContain(finalPath);
    expect(await fsp.readFile(finalPath, 'utf8')).toBe('conteúdo');
  });
});
