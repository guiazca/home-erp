import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { carryCredit, cardDebt } from './statement-math';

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
    expect(
      carryCredit([
        { total: new Prisma.Decimal('-0.1'), paid: new Prisma.Decimal(0) },
        { total: new Prisma.Decimal('0.3'), paid: new Prisma.Decimal('0.2') },
      ])[1]!.outstanding.toString(),
    ).toBe('0');
  });
});

describe('cardDebt', () => {
  const D = (n: string) => new Prisma.Decimal(n);
  const today = new Date('2026-12-20T00:00:00.000Z');
  const stmt = (closing: string, due: string, total: string, paid = '0') => ({
    totalAmount: D(total),
    paidAmount: D(paid),
    creditApplied: D('0'),
    closingDate: new Date(`${closing}T00:00:00.000Z`),
    dueDate: new Date(`${due}T00:00:00.000Z`),
  });

  it('adds every statement still owed, and separates what is overdue', () => {
    const debt = cardDebt(
      [
        stmt('2026-08-25', '2026-09-08', '310.40'), // overdue
        stmt('2026-09-25', '2026-10-08', '200.00'), // overdue
        stmt('2026-11-25', '2026-12-08', '200.00', '50.00'), // overdue, partly paid
        stmt('2026-12-25', '2027-01-08', '200.00'), // not yet due
        stmt('2026-10-25', '2026-11-08', '100.00', '100.00'), // paid
      ],
      today,
    );
    expect(debt.owed.toFixed(2)).toBe('860.40');
    expect(debt.overdue.toFixed(2)).toBe('660.40');
    expect(debt.overdueCount).toBe(3);
  });

  it('is zero when nothing is owed or nothing is overdue', () => {
    expect(cardDebt([], today)).toEqual({ owed: D('0'), overdue: D('0'), overdueCount: 0 });
    const debt = cardDebt([stmt('2026-12-25', '2027-01-08', '200.00')], today);
    expect(debt.owed.toFixed(2)).toBe('200.00');
    expect(debt.overdue.toFixed(2)).toBe('0.00');
    expect(debt.overdueCount).toBe(0);
  });
});
