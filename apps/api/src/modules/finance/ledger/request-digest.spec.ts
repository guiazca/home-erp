import { describe, expect, it } from 'vitest';
import { keyWithDigest, requestDigest } from './request-digest';

const base = { amount: '10.00', currency: 'EUR', date: new Date('2026-03-10'), description: 'x' };

describe('requestDigest (FIN-009)', () => {
  it('is the same for the same request written another way', () => {
    const other = { description: 'x', date: new Date('2026-03-10'), currency: 'eur', amount: '10', notes: '', idempotencyKey: 'k' };
    expect(requestDigest('expense', other)).toBe(requestDigest('expense', base));
  });

  it('changes with any field, a nested one included, and with the operation', () => {
    const digest = requestDigest('expense', base);
    expect(requestDigest('income', base)).not.toBe(digest);
    expect(requestDigest('expense', { ...base, description: 'y' })).not.toBe(digest);
    expect(requestDigest('expense', { ...base, tags: ['a'] })).not.toBe(digest);
    expect(requestDigest('expense', { ...base, otherPayment: { accountId: 'a', amount: '1' } })).not.toBe(
      requestDigest('expense', { ...base, otherPayment: { accountId: 'a', amount: '2' } }),
    );
  });

  it('is stored after the key, only when there is one', () => {
    expect(keyWithDigest('k', 'd')).toBe('k#d');
    expect(keyWithDigest('k', undefined)).toBe('k');
    expect(keyWithDigest(undefined, 'd')).toBeUndefined();
  });
});
