import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { carryCredit } from './statement-math';

const run = (...cycles: Array<[string, string]>) =>
  carryCredit(cycles.map(([total, paid]) => ({ total: new Prisma.Decimal(total), paid: new Prisma.Decimal(paid) }))).map((c) => [
    c.creditBroughtForward.toFixed(2),
    c.creditApplied.toFixed(2),
    c.outstanding.toFixed(2),
    c.creditCarriedForward.toFixed(2),
  ]);

describe('carryCredit', () => {
  it('keeps a statement owing what was not paid, with no credit', () => {
    expect(run(['100', '40'])).toEqual([['0.00', '0.00', '60.00', '0.00']]);
  });

  it('turns refunds larger than the cycle into credit for the following ones', () => {
    expect(run(['-100', '0'], ['30', '0'], ['0', '0'], ['90', '0'])).toEqual([
      ['0.00', '0.00', '0.00', '100.00'],
      ['100.00', '30.00', '0.00', '70.00'],
      ['70.00', '0.00', '0.00', '70.00'],
      ['70.00', '70.00', '20.00', '0.00'],
    ]);
  });

  it('turns a refund received after payment into credit', () => {
    expect(run(['60', '100'], ['50', '0'])).toEqual([
      ['0.00', '0.00', '0.00', '40.00'],
      ['40.00', '40.00', '10.00', '0.00'],
    ]);
  });

  it('never settles an earlier statement with later credit', () => {
    expect(run(['100', '0'], ['-100', '0'])).toEqual([
      ['0.00', '0.00', '100.00', '0.00'],
      ['0.00', '0.00', '0.00', '100.00'],
    ]);
  });

  it('keeps six decimal places exact', () => {
    expect(carryCredit([{ total: new Prisma.Decimal('-0.1'), paid: new Prisma.Decimal(0) }, { total: new Prisma.Decimal('0.3'), paid: new Prisma.Decimal('0.2') }])[1]!.outstanding.toString()).toBe('0');
  });
});
