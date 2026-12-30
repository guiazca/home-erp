import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { cardDebt, outstandingAfterChange, statementCreditCarriedForward, statementStatus } from './statement-math';

/*
 * The state of a statement is read when asked, from its amounts and the household's today:
 * the stored status cannot follow the calendar. Amounts below are written out by hand.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dec = (v: string | number) => new Prisma.Decimal(v);
const TODAY = D('2026-02-01');

const stmt = (
  over: Partial<{ totalAmount: string; paidAmount: string; creditApplied: string; closingDate: string; dueDate: string }> = {},
) => ({
  totalAmount: dec(over.totalAmount ?? '0'),
  paidAmount: dec(over.paidAmount ?? '0'),
  creditApplied: dec(over.creditApplied ?? '0'),
  closingDate: D(over.closingDate ?? '2026-01-10'),
  dueDate: D(over.dueDate ?? '2026-02-20'),
});

describe('statementStatus: read from the amounts and today', () => {
  it('is PAID when the amount is settled in full, by payments or by carried credit', () => {
    expect(statementStatus(stmt({ totalAmount: '100', paidAmount: '100' }), TODAY)).toBe('PAID');
    expect(statementStatus(stmt({ totalAmount: '100', creditApplied: '100' }), TODAY)).toBe('PAID');
  });

  it('is OVERDUE once the due day has passed with money still owed', () => {
    expect(statementStatus(stmt({ totalAmount: '100', dueDate: '2026-01-31' }), TODAY)).toBe('OVERDUE');
  });

  it('is not overdue on its due day itself', () => {
    expect(statementStatus(stmt({ totalAmount: '100', dueDate: '2026-02-01' }), TODAY)).not.toBe('OVERDUE');
  });

  it('is PARTIALLY_PAID when something was settled and the rest is not yet due', () => {
    expect(statementStatus(stmt({ totalAmount: '100', paidAmount: '40' }), TODAY)).toBe('PARTIALLY_PAID');
  });

  it('is CLOSED when its cycle has ended and nothing is owed or settled', () => {
    expect(statementStatus(stmt({ totalAmount: '0', closingDate: '2026-01-10' }), TODAY)).toBe('CLOSED');
  });

  it('is OPEN while its cycle is still running', () => {
    expect(statementStatus(stmt({ totalAmount: '0', closingDate: '2026-02-10' }), TODAY)).toBe('OPEN');
  });

  it('is still OPEN on its closing day, and CLOSED the day after', () => {
    expect(statementStatus(stmt({ totalAmount: '100', closingDate: '2026-02-01' }), TODAY)).toBe('OPEN');
    expect(statementStatus(stmt({ totalAmount: '100', closingDate: '2026-01-31' }), TODAY)).toBe('CLOSED');
  });

  it('a part payment does not hide that the rest is late', () => {
    expect(statementStatus(stmt({ totalAmount: '100', paidAmount: '99.99', dueDate: '2026-01-31' }), TODAY)).toBe('OVERDUE');
  });

  it('a statement whose refunds exceed its charges owes nothing and is not PAID: it has nothing to settle', () => {
    expect(statementStatus(stmt({ totalAmount: '-20', closingDate: '2026-01-10' }), TODAY)).toBe('CLOSED');
  });
});

describe('statementCreditCarriedForward', () => {
  it('passes on the surplus of an overpayment, after the credit used here', () => {
    // 120 paid on 100 owed: 20 surplus. 5 came in, 3 was used: 5 - 3 + 20 = 22.
    const carried = statementCreditCarriedForward({
      totalAmount: dec('100'),
      paidAmount: dec('120'),
      creditApplied: dec('3'),
      creditBroughtForward: dec('5'),
    });
    expect(carried.toString()).toBe('22');
  });

  it('passes on no surplus when the statement is not overpaid', () => {
    const carried = statementCreditCarriedForward({
      totalAmount: dec('100'),
      paidAmount: dec('80'),
      creditApplied: dec('3'),
      creditBroughtForward: dec('5'),
    });
    expect(carried.toString()).toBe('2');
  });
});

describe('outstandingAfterChange: what each statement would ask for after a change', () => {
  const statements = [
    { id: 'a', totalAmount: dec('100'), paidAmount: dec('0') },
    { id: 'b', totalAmount: dec('50'), paidAmount: dec('0') },
  ];

  it('moves only the statement changed, by the delta', () => {
    const out = outstandingAfterChange(statements, 'a', dec('10'));
    expect(out.map((s) => s.outstandingAfter.toString())).toEqual(['110', '50']);
  });

  it('changes nothing when no statement is named', () => {
    const out = outstandingAfterChange(statements, null, dec('10'));
    expect(out.map((s) => s.outstandingAfter.toString())).toEqual(['100', '50']);
  });

  it('carries an overpayment forward to the next statement, and a smaller total gives it more', () => {
    // A is paid 130 on 100 owed: 30 surplus flows into B (50 owed): B asks for 20.
    const paid = [
      { id: 'a', totalAmount: dec('100'), paidAmount: dec('130') },
      { id: 'b', totalAmount: dec('50'), paidAmount: dec('0') },
    ];
    expect(outstandingAfterChange(paid, 'a', dec('0')).map((s) => s.outstandingAfter.toString())).toEqual(['0', '20']);
    // A's total drops by 40 to 60: the surplus is 70, which settles B (50) entirely.
    expect(outstandingAfterChange(paid, 'a', dec('-40')).map((s) => s.outstandingAfter.toString())).toEqual(['0', '0']);
  });
});

describe('cardDebt: owed in total, and overdue on its own', () => {
  it('sums what is owed across statements, and only the overdue ones as overdue', () => {
    const out = cardDebt(
      [
        stmt({ totalAmount: '100', dueDate: '2026-01-15' }), // overdue on TODAY
        stmt({ totalAmount: '50', dueDate: '2026-02-20' }), // not yet due
        stmt({ totalAmount: '30', paidAmount: '30', dueDate: '2026-01-15' }), // settled: not overdue
      ],
      TODAY,
    );

    expect(out.owed.toString()).toBe('150');
    expect(out.overdue.toString()).toBe('100');
    expect(out.overdueCount).toBe(1);
  });

  it('owes nothing when every statement is settled', () => {
    const out = cardDebt([stmt({ totalAmount: '30', paidAmount: '30' })], TODAY);

    expect(out).toMatchObject({ overdueCount: 0 });
    expect(out.owed.toString()).toBe('0');
  });
});
