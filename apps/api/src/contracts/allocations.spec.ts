import { describe, expect, it } from 'vitest';
import { effectiveAllocations } from './allocations';
import { add } from '../shared/money';

const a = (billId: string, amount: string) => ({ billId, amount });
const values = (net: string, list: ReturnType<typeof a>[]) => Object.fromEntries(effectiveAllocations(net, list));

describe('effectiveAllocations', () => {
  it('keeps the allocations while the money covers them', () => {
    expect(values('100', [a('x', '40'), a('y', '60')])).toEqual({ x: '40.000000', y: '60.000000' });
  });

  it('a refund first consumes what was never allocated', () => {
    expect(values('39.90', [a('x', '39.90')])).toEqual({ x: '39.900000' });
  });

  it('then reduces in proportion, and the parts add up exactly to the money left', () => {
    expect(values('50', [a('x', '40'), a('y', '60')])).toEqual({ x: '20.000000', y: '30.000000' });
    const thirds = effectiveAllocations('100', [a('x', '50'), a('y', '50'), a('z', '50')]);
    expect(add(...thirds.values()).toString()).toBe('100');
  });

  it('is zero when everything was refunded', () => {
    expect(values('0', [a('x', '40')])).toEqual({ x: '0.000000' });
  });
});
