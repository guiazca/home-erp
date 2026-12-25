import { describe, expect, it, vi } from 'vitest';
import { AVATAR_MAX_BYTES, detectAvatarType } from './avatar';
import { ProfileService } from './profile.service';
import type { PrismaService } from '../prisma/prisma.service';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const webp = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1');

describe('detectAvatarType', () => {
  it('accepts PNG, JPEG and WebP by their content signature', () => {
    expect(detectAvatarType(png)).toBe('image/png');
    expect(detectAvatarType(jpeg)).toBe('image/jpeg');
    expect(detectAvatarType(webp)).toBe('image/webp');
  });

  it('refuses content whose signature is not an accepted image, whatever the client says', () => {
    expect(detectAvatarType(Buffer.from('%PDF-1.4', 'latin1'))).toBeNull();
    expect(detectAvatarType(Buffer.from('<svg></svg>'))).toBeNull();
    expect(detectAvatarType(Buffer.alloc(0))).toBeNull();
  });

  it('refuses a RIFF file that is not WebP', () => {
    expect(detectAvatarType(Buffer.from('RIFF\x00\x00\x00\x00WAVEfmt ', 'latin1'))).toBeNull();
  });
});

describe('ProfileService.setAvatar size boundary (senior review 02 L3-18)', () => {
  // A valid PNG signature followed by zero padding up to the requested size.
  const pngOf = (size: number) => Buffer.concat([png, Buffer.alloc(size - png.length)]);
  const make = () => {
    const tx = {
      userAvatar: { upsert: vi.fn().mockResolvedValue({}) },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
    return { service: new ProfileService(prisma as unknown as PrismaService), tx };
  };

  it('accepts an avatar of exactly the maximum size', async () => {
    const { service, tx } = make();
    await expect(service.setAvatar('u1', 'h1', pngOf(AVATAR_MAX_BYTES))).resolves.toEqual({ hasAvatar: true });
    expect(tx.userAvatar.upsert).toHaveBeenCalledTimes(1);
  });

  it('refuses an avatar one byte over the maximum, before touching the database', async () => {
    const { service, tx } = make();
    await expect(service.setAvatar('u1', 'h1', pngOf(AVATAR_MAX_BYTES + 1))).rejects.toMatchObject({ status: 400 });
    expect(tx.userAvatar.upsert).not.toHaveBeenCalled();
  });

  it('refuses an empty avatar', async () => {
    const { service, tx } = make();
    await expect(service.setAvatar('u1', 'h1', Buffer.alloc(0))).rejects.toMatchObject({ status: 400 });
    expect(tx.userAvatar.upsert).not.toHaveBeenCalled();
  });
});
