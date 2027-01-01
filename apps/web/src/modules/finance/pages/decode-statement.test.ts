import { describe, expect, it } from 'vitest';
import i18next from '../../../i18n';
import { MAX_STATEMENT_BYTES, decodeStatement, readStatement, toBase64, unreadableStatement } from './decode-statement';

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe('readStatement: the encoding is never guessed silently', () => {
  it('reads valid UTF-8 as UTF-8', () => {
    // «Ação» in UTF-8: A, ç = C3 A7, ã = C3 A3, o
    expect(readStatement(bytes(0x41, 0xc3, 0xa7, 0xc3, 0xa3, 0x6f))).toEqual({ text: 'Ação', encoding: 'utf-8' });
  });

  it('falls back to Windows-1252 for a bank export that is not UTF-8, and says so', () => {
    // «Ação» in Windows-1252: A, ç = E7, ã = E3, o. Not valid UTF-8, so it must fall back.
    expect(readStatement(bytes(0x41, 0xe7, 0xe3, 0x6f))).toEqual({ text: 'Ação', encoding: 'windows-1252' });
  });

  it('reads an empty file as empty UTF-8', () => {
    expect(readStatement(new ArrayBuffer(0))).toEqual({ text: '', encoding: 'utf-8' });
  });

  it('treats a lone 0xFF byte as Windows-1252, since a BOM needs both bytes', () => {
    expect(readStatement(bytes(0xff))).toEqual({ text: 'ÿ', encoding: 'windows-1252' });
  });

  it.each([
    ['UTF-16 little-endian', [0xff, 0xfe, 0x41, 0x00]],
    ['UTF-16 big-endian', [0xfe, 0xff, 0x00, 0x41]],
  ])('refuses a %s byte order mark instead of reading it as letters', (_name, values) => {
    expect(readStatement(bytes(...values))).toBeNull();
  });

  it('reads text that starts with 0xFF or 0xFE but has no byte order mark as Windows-1252', () => {
    expect(readStatement(bytes(0xff, 0x41))).toEqual({ text: 'ÿA', encoding: 'windows-1252' });
    expect(readStatement(bytes(0xfe, 0x41))).toEqual({ text: 'þA', encoding: 'windows-1252' });
  });

  it('refuses a file that contains a NUL byte, even when it is otherwise valid text', () => {
    // UTF-16 without a mark is valid UTF-8 when it is ASCII: the NULs give it away.
    expect(readStatement(bytes(0x41, 0x00, 0x42, 0x00))).toBeNull();
  });
});

describe('decodeStatement', () => {
  it('returns the text when readable, and null when refused', () => {
    expect(decodeStatement(bytes(0x41, 0xc3, 0xa7))).toBe('Aç');
    expect(decodeStatement(bytes(0xff, 0xfe))).toBeNull();
  });
});

describe('toBase64: the original bytes, as they were read (IMP-021)', () => {
  it('encodes a short file exactly', () => {
    expect(toBase64(bytes(0x48, 0x69))).toBe('SGk=');
  });

  it('encodes a file larger than one internal chunk exactly as Node does', () => {
    // The encoder works in 32 KiB chunks; the oracle is Node's Buffer, not this module.
    const values = Array.from({ length: 100_003 }, (_, i) => (i * 31) % 256);
    const buffer = new Uint8Array(values).buffer;
    expect(toBase64(buffer)).toBe(Buffer.from(values).toString('base64'));
  });

  it('keeps the upload within the 1 MB payload limit at the largest accepted file', () => {
    expect(Buffer.alloc(MAX_STATEMENT_BYTES).toString('base64').length).toBeLessThanOrEqual(1_000_000);
    expect(Buffer.alloc(MAX_STATEMENT_BYTES + 1).toString('base64').length).toBeGreaterThan(1_000_000);
  });
});

describe('unreadableStatement', () => {
  it('explains the refusal in Portuguese and tells the person what to do', () => {
    expect(unreadableStatement()).toMatch(/^O ficheiro não foi lido/);
    expect(unreadableStatement()).toMatch(/UTF-8/);
  });

  it('follows a language chosen after the module loaded (ADR-0064)', async () => {
    await i18next.changeLanguage('en');
    try {
      expect(unreadableStatement()).toBe(i18next.t('unreadableStatement', { ns: 'imports', lng: 'en' }));
      expect(unreadableStatement()).not.toMatch(/ficheiro/);
    } finally {
      await i18next.changeLanguage('pt-PT');
    }
  });
});
