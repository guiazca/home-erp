import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { committedCharges } from './commitments';

/*
 * What is promised and not yet paid in a period. The database is a small in-memory
 * stand-in that honours only the filters the code asks for (household, ids, and the
 * bill filters of the substitution read), so a missing filter in the code shows up as
 * a commitment that should not be there. Expected amounts are written out by hand.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dec = (v: string) => new Prisma.Decimal(v);

const PERIOD = { from: D('2026-03-01'), to: D('2026-03-31'), today: D('2026-03-15') };

type Charge = {
  id: string;
  dueDate: Date;
  status: string;
  expectedAmount: Prisma.Decimal | null;
  currency: string;
  transaction: null;
};

function rule(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'rule-1',
    householdId: 'h1',
    isActive: false,
    categoryId: 'cat-food',
    contractId: null as string | null,
    accountId: 'acc-1' as string | null,
    expectedAmount: dec('80') as Prisma.Decimal | null,
    toleranceDays: 5,
    frequency: 'MONTHLY',
    dayOfMonth: 10,
    startDate: D('2026-01-10'),
    endDate: null,
    account: null,
    category: { type: 'EXPENSE' },
    charges: [] as Charge[],
    ...over,
  };
}

const charge = (id: string, dueIso: string, over: Partial<Charge> = {}): Charge => ({
  id,
  dueDate: D(dueIso),
  status: 'EXPECTED',
  expectedAmount: null,
  currency: 'EUR',
  transaction: null,
  ...over,
});

type Bill = {
  id: string;
  householdId: string;
  contractId: string | null;
  dueDate: Date;
  totalAmount: Prisma.Decimal;
  currency: string;
};

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: 'bill-1',
  householdId: 'h1',
  contractId: 'contract-1',
  dueDate: D('2026-03-11'),
  totalAmount: dec('100'),
  currency: 'EUR',
  ...over,
});

type BillWhere = {
  householdId?: string;
  id?: { in: string[] };
  contractId?: { not: null };
  totalAmount?: { gte: number };
  dueDate?: { lte: Date };
};

/**
 * A debit that paid `amount` of the bill, shaped as the payment include returns it. The
 * fake does not apply the payment filter (kind and status): the fixtures are already active.
 */
function paymentOf(bill: Bill, amount: string) {
  return {
    transaction: {
      id: `pay-${bill.id}-${amount}`,
      kind: 'EXPENSE',
      status: 'CLEARED',
      postings: [{ categoryId: 'cat-food', currency: bill.currency, amount: dec(amount), account: { name: 'Conta' } }],
      reversals: [],
      billPayments: [{ billId: bill.id, amount: dec(amount), bill: { totalAmount: bill.totalAmount } }],
      refundsReceived: [],
    },
  };
}

/** Honours the household, id, contract, amount and due-date filters of the reads. */
function fakeDb(rules: ReturnType<typeof rule>[], bills: Bill[] = [], paid: Record<string, string[]> = {}) {
  const billMatches = (b: Bill, where: BillWhere) =>
    (where.householdId === undefined || b.householdId === where.householdId) &&
    (where.id === undefined || where.id.in.includes(b.id)) &&
    (where.contractId === undefined || (where.contractId.not === null && b.contractId !== null)) &&
    (where.totalAmount === undefined || b.totalAmount.greaterThanOrEqualTo(where.totalAmount.gte)) &&
    (where.dueDate === undefined || b.dueDate.getTime() <= where.dueDate.lte.getTime());
  return {
    bill: {
      findMany: vi.fn((args: { where: BillWhere }) =>
        Promise.resolve(
          bills
            .filter((b) => billMatches(b, args.where))
            .map((b) => ({ ...b, payments: (paid[b.id] ?? []).map((amount) => paymentOf(b, amount)), adjustments: [] })),
        ),
      ),
    },
    recurringRule: {
      findMany: vi.fn((args: { where: { householdId: string } }) =>
        Promise.resolve(rules.filter((r) => r.householdId === args.where.householdId)),
      ),
    },
  };
}

// Amounts are compared by value: a charge comes out as written ("80"), a bill as stored at
// money scale ("100.000000"). Both are the same decimal; the test does not pin the spelling.
const run = async (db: ReturnType<typeof fakeDb>, hidden: string[] = []) =>
  (await committedCharges(db as unknown as Prisma.TransactionClient, 'h1', PERIOD, hidden)).map((c) => ({
    ...c,
    amount: dec(c.amount).toString(),
  }));

describe('committedCharges: what is promised and not yet paid', () => {
  it('counts an expected charge at its own amount when no bill stands for it', async () => {
    const db = fakeDb([rule({ charges: [charge('c1', '2026-03-10')] })]);

    expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '80' }]);
  });

  it('prefers the charge amount over the rule amount', async () => {
    const db = fakeDb([rule({ charges: [charge('c1', '2026-03-10', { expectedAmount: dec('90.5') })] })]);

    expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '90.5' }]);
  });

  it('counts nothing when neither the charge nor the rule has an amount', async () => {
    const db = fakeDb([rule({ expectedAmount: null, charges: [charge('c1', '2026-03-10')] })]);

    expect(await run(db)).toEqual([]);
  });

  it('leaves out charges due outside the period, on either edge', async () => {
    // An active rule: a paused one would also drop the 31st, which is after today (D10, tested below).
    const db = fakeDb([
      rule({
        isActive: true,
        charges: [
          charge('before', '2026-02-28'),
          charge('first', '2026-03-01'),
          charge('last', '2026-03-31'),
          charge('after', '2026-04-01'),
        ],
      }),
    ]);

    // The two edges are inclusive: 1 March and 31 March count, 28 February and 1 April do not.
    expect(await run(db)).toEqual([
      { categoryId: 'cat-food', currency: 'EUR', amount: '80' },
      { categoryId: 'cat-food', currency: 'EUR', amount: '80' },
    ]);
  });

  it('leaves out a charge already paid', async () => {
    const db = fakeDb([rule({ charges: [charge('c1', '2026-03-10', { status: 'PAID' })] })]);

    expect(await run(db)).toEqual([]);
  });

  it('stops counting a missing charge that has no bill, once the checks report it', async () => {
    const db = fakeDb([rule({ charges: [charge('c1', '2026-03-10', { status: 'MISSING' })] })]);

    expect(await run(db)).toEqual([]);
  });

  it('leaves out rules with no category', async () => {
    const db = fakeDb([rule({ categoryId: null, charges: [charge('c1', '2026-03-10')] })]);

    expect(await run(db)).toEqual([]);
  });

  it('counts a paused rule only for charges already due (D10): later ones are not owed', async () => {
    const db = fakeDb([
      rule({
        isActive: false,
        charges: [charge('due', '2026-03-10'), charge('later', '2026-03-20')],
      }),
    ]);

    // Today is 15 March: the 10th is still owed, the 20th is not yet a commitment.
    expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '80' }]);
  });

  it('reads one household only: another household rule never counts', async () => {
    const db = fakeDb(
      [
        rule({ householdId: 'h2', charges: [charge('c1', '2026-03-10')] }),
        rule({ id: 'rule-mine', charges: [charge('c2', '2026-03-10', { expectedAmount: dec('12') })] }),
        // A bill of this household that stands for a charge, so the bill read runs.
        rule({
          id: 'rule-contract',
          contractId: 'contract-1',
          expectedAmount: null,
          charges: [charge('c3', '2026-03-20', { expectedAmount: dec('5') })],
        }),
      ],
      [bill({ id: 'bill-mine', contractId: 'contract-1', dueDate: D('2026-03-21'), totalAmount: dec('9') })],
    );

    expect(await run(db)).toEqual([
      { categoryId: 'cat-food', currency: 'EUR', amount: '12' },
      { categoryId: 'cat-food', currency: 'EUR', amount: '9' },
    ]);
    expect(db.recurringRule.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { householdId: 'h1' } }));
    // Every bill read is scoped too, both the substitution read and the one that loads the bills of the charges.
    expect(db.bill.findMany.mock.calls.length).toBeGreaterThan(0);
    for (const [args] of db.bill.findMany.mock.calls) {
      expect(args.where.householdId).toBe('h1');
    }
  });

  it('leaves out an obligation paid from an account the viewer cannot see (ADR-0050)', async () => {
    const db = fakeDb([
      rule({ id: 'hidden-rule', accountId: 'acc-hidden', charges: [charge('c1', '2026-03-10')] }),
      rule({ id: 'shared-rule', accountId: 'acc-shared', expectedAmount: dec('7'), charges: [charge('c2', '2026-03-10')] }),
    ]);

    expect(await run(db, ['acc-hidden'])).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '7' }]);
  });

  describe('a contract bill that stands for the charge', () => {
    it('counts what the bill still asks for, not the expected charge amount', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })],
        [bill({ totalAmount: dec('100'), dueDate: D('2026-03-11') })],
      );

      // The charge expects 80 and the bill came in at 100: the bill is what is owed.
      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '100' }]);
    });

    it('counts only what a partly paid bill still asks for', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })],
        [bill({ totalAmount: dec('100'), dueDate: D('2026-03-11') })],
        { 'bill-1': ['40'] },
      );

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '60' }]);
    });

    it('counts nothing once the bill is paid in full', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })],
        [bill({ totalAmount: dec('100'), dueDate: D('2026-03-11') })],
        { 'bill-1': ['60', '40'] },
      );

      expect(await run(db)).toEqual([]);
    });

    it('counts a missing charge that a bill stands for, since the bill is what is owed', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10', { status: 'MISSING' })] })],
        [bill({ totalAmount: dec('100'), dueDate: D('2026-03-11') })],
      );

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '100' }]);
    });

    it('keeps the currency of the bill', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10', { currency: 'EUR' })] })],
        [bill({ totalAmount: dec('40'), currency: 'BRL', dueDate: D('2026-03-10') })],
      );

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'BRL', amount: '40' }]);
    });

    it('is not used when the bill is further from the charge than the tolerance window', async () => {
      // Tolerance is 5 days but the window is never shorter than 10: 31 days away is far outside it.
      const db = fakeDb([rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })], [bill({ dueDate: D('2026-04-10') })]);

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '80' }]);
    });

    it('is not used when it belongs to another contract', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })],
        [bill({ contractId: 'contract-2', dueDate: D('2026-03-10') })],
      );

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '80' }]);
    });

    it('is not used when it belongs to another household', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })],
        [bill({ householdId: 'h2', dueDate: D('2026-03-10') })],
      );

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '80' }]);
    });

    it('a credit bill (negative total) does not stand for a charge still to come', async () => {
      const db = fakeDb(
        [rule({ contractId: 'contract-1', charges: [charge('c1', '2026-03-10')] })],
        [bill({ totalAmount: dec('-20'), dueDate: D('2026-03-10') })],
      );

      expect(await run(db)).toEqual([{ categoryId: 'cat-food', currency: 'EUR', amount: '80' }]);
    });
  });
});
