import { describe, expect, it, vi } from 'vitest';
import { AUDIT_RULE } from './three-level-audit';
import { AUTO_RESOLUTION, closeDebitAlerts } from './debit-alerts';

describe('closeDebitAlerts', () => {
  it('does nothing when the transaction has no open audit alert', async () => {
    const tx = { reviewItem: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() } };
    await closeDebitAlerts(tx as never, 'household-1', 'tx-1');
    expect(tx.reviewItem.updateMany).not.toHaveBeenCalled();
  });

  it('looks only for open or snoozed alerts of this household and rule', async () => {
    const tx = { reviewItem: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() } };
    await closeDebitAlerts(tx as never, 'household-1', 'tx-1');
    expect(tx.reviewItem.findMany).toHaveBeenCalledWith({
      where: {
        householdId: 'household-1',
        subjectType: 'Transaction',
        subjectId: 'tx-1',
        status: { in: ['OPEN', 'SNOOZED'] },
        discrepancy: { detectedByRule: AUDIT_RULE },
      },
      select: { id: true },
    });
  });

  it('resolves the open alerts with the stable automatic resolution, scoped to the household', async () => {
    const tx = {
      reviewItem: {
        findMany: vi.fn().mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]),
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };
    await closeDebitAlerts(tx as never, 'household-1', 'tx-1');
    expect(tx.reviewItem.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['r1', 'r2'] }, householdId: 'household-1', status: { in: ['OPEN', 'SNOOZED'] } },
      data: { status: 'RESOLVED', resolvedAt: expect.any(Date), resolution: AUTO_RESOLUTION },
    });
  });
});
