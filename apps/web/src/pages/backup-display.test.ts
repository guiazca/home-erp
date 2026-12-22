import { describe, expect, it } from 'vitest';
import { formatBytes } from './backup-display';

describe('formatBytes', () => {
  it('writes sizes with the decimal separator of the household locale', () => {
    expect(formatBytes(1536, 'pt-PT')).toBe('1,5 KB');
    expect(formatBytes(1536, 'en-GB')).toBe('1.5 KB');
  });

  it('keeps bytes whole and marks a missing size', () => {
    expect(formatBytes(900, 'pt-PT')).toBe('900 B');
    expect(formatBytes(null, 'pt-PT')).toBe('—');
  });
});
