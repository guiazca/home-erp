import { describe, expect, it } from 'vitest';
import { AVATAR_MAX_BYTES, detectAvatarType } from './avatar';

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

  it('caps the avatar size at 256 KiB', () => {
    expect(AVATAR_MAX_BYTES).toBe(256 * 1024);
  });
});
