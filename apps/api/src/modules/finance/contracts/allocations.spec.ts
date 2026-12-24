import { describe, expect, it } from 'vitest';
import { effectiveAllocations, settleDebit } from './allocations';
import { add } from '../../../shared/money';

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

describe('settleDebit with linked refunds', () => {
  const bill = (billId: string, amount: string, billTotal: string) => ({ billId, amount, billTotal });
  const paidOf = (r: ReturnType<typeof settleDebit>) => Object.fromEntries(r.paid);

  it('returns an overcharge: the bill is paid exactly', () => {
    const r = settleDebit('49.90', '10', [bill('a', '49.90', '39.90')]);
    expect([paidOf(r), r.refundsBeyondBills]).toEqual([{ a: '39.900000' }, '0.000000']);
  });

  it('takes the unallocated part of the debit first', () => {
    const r = settleDebit('100', '15', [bill('a', '90', '80')]);
    expect([paidOf(r), r.unallocated]).toEqual([{ a: '85.000000' }, '0.000000']);
    expect(settleDebit('100', '4', [bill('a', '90', '80')])).toMatchObject({ unallocated: '6.000000' });
  });

  it('never takes a bill below its total, and reports what is left over', () => {
    const r = settleDebit('49.90', '10', [bill('a', '49.90', '49.90')]);
    expect([paidOf(r), r.refundsBeyondBills]).toEqual([{ a: '49.900000' }, '10.000000']);
  });

  it('reduces only the bill that got more than its total, to the last cent', () => {
    const r = settleDebit('100', '10', [bill('a', '40', '40'), bill('b', '60', '50')]);
    expect(paidOf(r)).toEqual({ a: '40.000000', b: '50.000000' });
    const thirds = settleDebit('33', '1', [bill('a', '11', '10'), bill('b', '11', '10'), bill('c', '11', '10')]);
    expect([...thirds.paid.values()].reduce((s, v) => s + Number(v), 0)).toBeCloseTo(32, 6);
  });

  it('without linked refunds it is the allocation rule unchanged', () => {
    expect(paidOf(settleDebit('80', '0', [bill('a', '60', '60'), bill('b', '40', '40')]))).toEqual({ a: '48.000000', b: '32.000000' });
  });
});

describe('settleDebit: money nobody has explained (C7-C)', () => {
  const bill = (billId: string, amount: string, billTotal: string) => ({ billId, amount, billTotal });
  const pendingOf = (r: ReturnType<typeof settleDebit>) => Object.fromEntries(r.pending);

  it('is pending on the bill, which keeps counting it as paid', () => {
    const r = settleDebit('50', '20', [bill('a', '50', '50')]);
    expect([Object.fromEntries(r.paid), pendingOf(r)]).toEqual([{ a: '50.000000' }, { a: '20.000000' }]);
  });

  it('is shared over several bills and adds up exactly', () => {
    const r = settleDebit('90', '10', [bill('a', '30', '30'), bill('b', '30', '30'), bill('c', '30', '30')]);
    expect(add(...r.pending.values()).toString()).toBe('10');
  });

  it('is empty when the overpayment or the unclaimed part covers what came back', () => {
    expect(pendingOf(settleDebit('60', '10', [bill('a', '60', '50')]))).toEqual({ a: '0.000000' });
    expect(pendingOf(settleDebit('60', '10', [bill('a', '50', '50')]))).toEqual({ a: '0.000000' });
  });
});
