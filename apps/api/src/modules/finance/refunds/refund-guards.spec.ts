import { describe, expect, it, vi } from 'vitest';

// The catalog gives a fixed text per code; these tests check the codes and values stored.
vi.mock('../../../shared/error-catalog', () => ({
  textOrCode: (code: string, params?: Record<string, unknown>) => `${code}:${JSON.stringify(params ?? {})}`,
}));

import { countActiveLinks, releaseLinksForCancellation } from './refund-guards';

const HOUSEHOLD = 'household-1';

function txWith(opts: { asExpense: number; given: unknown[] }) {
  return {
    refundLink: {
      count: vi.fn().mockResolvedValue(opts.asExpense),
      findMany: vi.fn().mockResolvedValue(opts.given),
      update: vi.fn().mockResolvedValue({}),
    },
    auditEvent: { create: vi.fn().mockResolvedValue({}) },
  };
}

describe('releaseLinksForCancellation', () => {
  it('refuses to cancel an expense that still has refunds, and changes nothing', async () => {
    const tx = txWith({ asExpense: 2, given: [] });
    await expect(releaseLinksForCancellation(tx as never, HOUSEHOLD, 'exp-1', 'user cancelled')).rejects.toMatchObject({
      response: { messageCode: 'REFUND_EXPENSE_HAS_LINKS' },
    });
    expect(tx.refundLink.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('checks active expense links inside the household', async () => {
    const tx = txWith({ asExpense: 0, given: [] });
    await releaseLinksForCancellation(tx as never, HOUSEHOLD, 'credit-1', 'x');
    expect(tx.refundLink.count).toHaveBeenCalledWith({
      where: { householdId: HOUSEHOLD, expenseTransactionId: 'credit-1', unlinkedAt: null },
    });
  });

  it('voids each link a cancelled credit gave, and audits it with the amount and currency', async () => {
    const tx = txWith({
      asExpense: 0,
      given: [
        {
          id: 'link-1',
          expenseTransactionId: 'exp-1',
          amount: { toString: () => '12.50' },
          currency: 'BRL',
        },
      ],
    });
    await releaseLinksForCancellation(tx as never, HOUSEHOLD, 'credit-1', 'duplicate', 'user-1');

    expect(tx.refundLink.findMany).toHaveBeenCalledWith({
      where: { householdId: HOUSEHOLD, creditTransactionId: 'credit-1', unlinkedAt: null },
      select: expect.any(Object),
    });
    expect(tx.refundLink.update).toHaveBeenCalledWith({
      where: { id: 'link-1' },
      data: {
        unlinkedAt: expect.any(Date),
        unlinkedByUserId: 'user-1',
        unlinkReason: expect.stringContaining('REFUND_AUDIT_CREDIT_VOIDED'),
      },
    });
    const audit = tx.auditEvent.create.mock.calls[0]![0].data;
    expect(audit).toMatchObject({
      householdId: HOUSEHOLD,
      actorType: 'HUMAN',
      actorId: 'user-1',
      action: 'refund.unlinked',
      entityType: 'RefundLink',
      entityId: 'link-1',
      changedFields: ['unlinkedAt'],
    });
    expect(audit.reason).toContain('"amount":"12,50"');
    expect(audit.reason).toContain('"currency":"BRL"');
    expect(audit.reason).toContain('"creditId":"credit-1"');
    expect(audit.reason).toContain('"expenseId":"exp-1"');
  });

  it('does nothing else for a credit without links', async () => {
    const tx = txWith({ asExpense: 0, given: [] });
    await releaseLinksForCancellation(tx as never, HOUSEHOLD, 'credit-1', 'x');
    expect(tx.refundLink.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});

describe('countActiveLinks', () => {
  it('counts active links where the transactions take part on either side, in the household', async () => {
    const count = vi.fn().mockResolvedValue(3);
    await expect(countActiveLinks({ refundLink: { count } } as never, HOUSEHOLD, ['a', 'b'])).resolves.toBe(3);
    expect(count).toHaveBeenCalledWith({
      where: {
        householdId: HOUSEHOLD,
        unlinkedAt: null,
        OR: [{ creditTransactionId: { in: ['a', 'b'] } }, { expenseTransactionId: { in: ['a', 'b'] } }],
      },
    });
  });
});
