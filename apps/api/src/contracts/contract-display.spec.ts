import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { display } from './contracts.service';

describe('display (audit trail of contract changes)', () => {
  it('formats a stored decimal as a money string', () => {
    expect(display(new Prisma.Decimal('1234.5'))).toBe('1234.500000');
  });

  it('keeps scalar values as they are', () => {
    expect(display('MONTHLY')).toBe('MONTHLY');
    expect(display(12)).toBe('12');
    expect(display(null)).toBe('—');
  });

  it('does not throw on a value that is neither a decimal nor a scalar', () => {
    expect(() => display({ nested: true })).not.toThrow();
  });
});
