import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../shared/error-catalog', () => ({ textOrCode: (code: string) => code }));

import { billStanding, grossAmount, returnedAmount, revokeStaleAdjustments, type DebitRow } from './bill-settlement';

// Synthetic money: amounts are strings, as Prisma Decimal prints them.
const dec = (value: string) => ({ toString: () => value });
const EUR = 'EUR';

/** A bank debit of the expense category, paying the given bill allocations. */
function debit(opts: {
  gross: string;
  allocations?: Array<{ billId: string; amount: string; billTotal: string }>;
  reversals?: string[];
  refunds?: Array<{ amount: string; currency: string }>;
  categoryId?: string | null;
}): DebitRow {
  return {
    postings: [{ categoryId: opts.categoryId === undefined ? 'cat-utility' : opts.categoryId, currency: EUR, amount: dec(opts.gross) }],
    reversals: (opts.reversals ?? []).map((amount) => ({
      postings: [{ categoryId: 'cat-utility', currency: EUR, amount: dec(amount) }],
    })),
    billPayments: (opts.allocations ?? []).map((a) => ({
      billId: a.billId,
      amount: dec(a.amount),
      bill: { totalAmount: dec(a.billTotal) },
    })),
    refundsReceived: (opts.refunds ?? []).map((r) => ({ amount: dec(r.amount), currency: r.currency })),
  } as never;
}

const bill = (total: string) => ({ id: 'bill-1', totalAmount: dec(total), currency: EUR });

describe('grossAmount and returnedAmount', () => {
  it('reads the expense category line of a debit, ignoring lines without a category', () => {
    const t = debit({ gross: '80.00' });
    expect(grossAmount(t, EUR)).toBe('80.000000');
    expect(grossAmount(debit({ gross: '80.000000', categoryId: null }), EUR)).toBeNull();
  });

  it('counts money that came back through reversals and linked refunds of the same currency', () => {
    const t = debit({ gross: '80.00', reversals: ['-10.00'], refunds: [{ amount: '25.00', currency: EUR }] });
    expect(returnedAmount(t, EUR)).toBe('35.000000');
  });

  it('does not count a refund in another currency', () => {
    const t = debit({ gross: '80.00', refunds: [{ amount: '25.00', currency: 'USD' }] });
    expect(returnedAmount(t, EUR)).toBe('0.000000');
  });
});

describe('billStanding (ADR-0022)', () => {
  it('a bill paid in full owes nothing', () => {
    const standing = billStanding(
      bill('100.00'),
      [debit({ gross: '100.00', allocations: [{ billId: 'bill-1', amount: '100.00', billTotal: '100.00' }] })],
      [],
    );
    expect(standing).toMatchObject({
      billTotal: '100.000000',
      billed: '100.000000',
      paid: '100.000000',
      outstanding: '0.000000',
      pending: '0.000000',
    });
  });

  it('a partly paid bill owes what it still lacks', () => {
    const standing = billStanding(
      bill('100.00'),
      [debit({ gross: '60.00', allocations: [{ billId: 'bill-1', amount: '60.00', billTotal: '100.00' }] })],
      [],
    );
    expect(standing).toMatchObject({ billed: '100.000000', paid: '60.000000', outstanding: '40.000000' });
  });

  it('money returned and not yet explained is pending, and the bill keeps counting it as paid', () => {
    const standing = billStanding(
      bill('100.00'),
      [debit({ gross: '100.00', reversals: ['-10.00'], allocations: [{ billId: 'bill-1', amount: '100.00', billTotal: '100.00' }] })],
      [],
    );
    // ADR-0022 rule 3: until a person explains it, the bill counts as it was (paid).
    expect(standing).toMatchObject({ pending: '10.000000', paid: '100.000000', outstanding: '0.000000' });
  });

  it('a reduction lowers what is billed and what is paid, and leaves the debt unchanged (ADR-0022 table)', () => {
    const debits = [
      debit({ gross: '100.00', reversals: ['-10.00'], allocations: [{ billId: 'bill-1', amount: '100.00', billTotal: '100.00' }] }),
    ];
    const before = billStanding(bill('100.00'), debits, []);
    const after = billStanding(bill('100.00'), debits, [{ kind: 'REDUCTION', amount: dec('10.00') }]);
    expect(after).toMatchObject({ reduced: '10.000000', billed: '90.000000', pending: '0.000000' });
    // The table of the ADR: billed down, paid down, owed unchanged.
    expect(before.paid).toBe('100.000000');
    expect(after.paid).toBe('90.000000');
    expect(after.outstanding).toBe(before.outstanding);
  });

  it('a reopened payment raises the debt again, and never shows a negative amount outstanding', () => {
    const debits = [debit({ gross: '100.00', allocations: [{ billId: 'bill-1', amount: '100.00', billTotal: '100.00' }] })];
    const reopened = billStanding(bill('100.00'), debits, [{ kind: 'REOPENED', amount: dec('30.00') }]);
    expect(reopened).toMatchObject({ reopened: '30.000000', paid: '70.000000', outstanding: '30.000000' });

    const overpaid = billStanding(
      bill('100.00'),
      [debit({ gross: '150.00', allocations: [{ billId: 'bill-1', amount: '150.00', billTotal: '100.00' }] })],
      [],
    );
    expect(overpaid.outstanding).toBe('0.000000');
  });
});

describe('revokeStaleAdjustments (ADR-0022 rule 7)', () => {
  /** A paid bill whose money came back by 10: pending 10. Adjustments are given oldest first. */
  function stateWith(adjustments: Array<{ id: string; kind: 'REDUCTION' | 'REOPENED'; amount: string }>, returned: string) {
    const payment = debit({
      gross: '100.00',
      reversals: [`-${returned}`],
      allocations: [{ billId: 'bill-1', amount: '100.00', billTotal: '100.00' }],
    });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      bill: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'bill-1',
          totalAmount: dec('100.00'),
          currency: EUR,
          payments: [{ transaction: payment }],
          adjustments: adjustments.map((a) => ({ id: a.id, kind: a.kind, amount: dec(a.amount) })),
        }),
      },
      billAdjustment: { update: vi.fn().mockResolvedValue({}) },
      auditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    return tx;
  }

  it('withdraws the newest decisions first while they exceed the returned money, each audited', async () => {
    // Returned 10. Decided: reduction 10 (old) + reopened 5 (new) = 15 > 10: only the newest goes.
    const tx = stateWith(
      [
        { id: 'adj-old', kind: 'REDUCTION', amount: '10.00' },
        { id: 'adj-new', kind: 'REOPENED', amount: '5.00' },
      ],
      '10.00',
    );
    await revokeStaleAdjustments(tx as never, 'household-1', { billIds: ['bill-1'] }, 'user-1');

    expect(tx.billAdjustment.update).toHaveBeenCalledTimes(1);
    expect(tx.billAdjustment.update).toHaveBeenCalledWith({
      where: { id: 'adj-new' },
      data: { revokedAt: expect.any(Date), revokedById: 'user-1', revokeReason: 'CONTRACT_BILL_AUTO_REVOKED' },
    });
    expect(tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: 'household-1',
      actorType: 'SYSTEM',
      action: 'bill.adjustment_revoked',
      entityType: 'Bill',
      entityId: 'bill-1',
    });
  });

  it('keeps every decision that the returned money still covers', async () => {
    const tx = stateWith([{ id: 'adj-1', kind: 'REDUCTION', amount: '10.00' }], '10.00');
    await revokeStaleAdjustments(tx as never, 'household-1', { billIds: ['bill-1'] });
    expect(tx.billAdjustment.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('locks the bill row before reading its decisions', async () => {
    const tx = stateWith([], '10.00');
    await revokeStaleAdjustments(tx as never, 'household-1', { billIds: ['bill-1'] });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.bill.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'bill-1', householdId: 'household-1' } }));
  });
});
