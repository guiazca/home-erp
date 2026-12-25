// The declaration a ticked line needs before it books, decided from its verdict alone.
// Synthetic data only.
import { describe, expect, it } from 'vitest';
import { declarationNeeded } from './declaration-rule';

describe('declarationNeeded', () => {
  it('a bank line that repeats an existing movement needs a declaration', () => {
    expect(declarationNeeded('EXACT', null)).toBe(true);
  });

  it('a bank line that only looks like one does not need a declaration', () => {
    expect(declarationNeeded('PROBABLE', null)).toBe(false);
    expect(declarationNeeded('NEW', null)).toBe(false);
  });

  it('a card refund that repeats needs a declaration', () => {
    expect(declarationNeeded('EXACT', 'REFUND')).toBe(true);
  });

  it('a card payment that repeats does not need one: linking books nothing', () => {
    expect(declarationNeeded('EXACT', 'PAYMENT')).toBe(false);
  });

  it('a card refund that only looks like a repeat does not need one', () => {
    expect(declarationNeeded('PROBABLE', 'REFUND')).toBe(false);
  });
});
