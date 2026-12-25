import { describe, expect, it } from 'vitest';
import { sanitizeFileName } from './file-name';

describe('sanitizeFileName', () => {
  it('keeps a plain name and its extension', () => {
    expect(sanitizeFileName('My video.mp4')).toBe('My video.mp4');
  });

  it('removes path traversal and separators', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('etc_passwd');
    expect(sanitizeFileName('C:\\Windows\\evil.exe')).toBe('C__Windows_evil.exe');
  });

  it('replaces control characters and characters reserved by common filesystems with underscores', () => {
    expect(sanitizeFileName('a\u0000b<c>d:e"f|g?h*i.mp4')).toBe('a_b_c_d_e_f_g_h_i.mp4');
  });

  it('never returns a leading dot, so hidden files cannot be created', () => {
    expect(sanitizeFileName('.bashrc')).toBe('bashrc');
    expect(sanitizeFileName('...')).toBe('download');
  });

  it('avoids Windows reserved device names', () => {
    expect(sanitizeFileName('CON.mp4')).toBe('_CON.mp4');
  });

  it('falls back to a default when nothing usable is left', () => {
    expect(sanitizeFileName('   ')).toBe('download');
    expect(sanitizeFileName('')).toBe('download');
  });

  it('limits the length while keeping the extension', () => {
    const name = `${'a'.repeat(300)}.mp4`;
    const result = sanitizeFileName(name);
    expect(result.length).toBeLessThanOrEqual(120);
    expect(result.endsWith('.mp4')).toBe(true);
  });
});

describe('sanitizeFileName truncation (L04-05)', () => {
  it('does not leave a dot before the extension when the cut lands on one', () => {
    // 119 characters then a dot, then a long extension-free tail: the cut at MAX_LENGTH - ext length
    // would end the base in '.', which must not survive before '.mp4'.
    const title = `${'a'.repeat(115)}.${'b'.repeat(20)}.mp4`;
    const result = sanitizeFileName(title);
    expect(result.endsWith('.mp4')).toBe(true);
    expect(result).not.toContain('..');
    expect(result.slice(0, -4)).not.toMatch(/\.$/);
    expect(result.length).toBeLessThanOrEqual(120);
  });
});
