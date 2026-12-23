import { describe, expect, it } from 'vitest';
import { detectAttachmentType } from './attachment-types';

describe('detectAttachmentType: the type the content proves', () => {
  it('recognises PDF, PNG and JPEG by their signatures', () => {
    expect(detectAttachmentType(Buffer.from('%PDF-1.7 conteúdo fictício'))).toBe('application/pdf');
    expect(detectAttachmentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBe('image/png');
    expect(detectAttachmentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe('image/jpeg');
  });

  it('refuses anything else, including HTML, a near-miss signature and an empty file', () => {
    expect(detectAttachmentType(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(detectAttachmentType(Buffer.from('%PDF is not followed by a dash'))).toBeNull();
    expect(detectAttachmentType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(detectAttachmentType(Buffer.alloc(0))).toBeNull();
  });
});
