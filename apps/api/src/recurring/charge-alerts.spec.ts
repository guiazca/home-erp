import { describe, expect, it, vi } from 'vitest';
import { AUTO_RESOLUTION } from '../contracts/debit-alerts';
import { closeMissingAlert, releaseCharge } from './charge-alerts';

const HOUSEHOLD = 'household-1';

function txWith(current: { expectedChargeId: string | null } | null) {
  return {
    transaction: {
      findFirst: vi.fn().mockResolvedValue(current),
      update: vi.fn().mockResolvedValue({}),
    },
    expectedCharge: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    reviewItem: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
}

describe('closeMissingAlert', () => {
  it('closes the open or snoozed alerts about the charge with the automatic resolution by default', async () => {
    const tx = txWith(null);
    await closeMissingAlert(tx as never, HOUSEHOLD, 'charge-1');
    expect(tx.reviewItem.updateMany).toHaveBeenCalledWith({
      where: { subjectType: 'ExpectedCharge', subjectId: 'charge-1', householdId: HOUSEHOLD, status: { in: ['OPEN', 'SNOOZED'] } },
      data: { status: 'RESOLVED', resolvedAt: expect.any(Date), resolution: AUTO_RESOLUTION },
    });
  });

  it('uses the resolution given by the caller', async () => {
    const tx = txWith(null);
    await closeMissingAlert(tx as never, HOUSEHOLD, 'charge-1', 'PAID_ELSEWHERE');
    expect(tx.reviewItem.updateMany.mock.calls[0]![0].data.resolution).toBe('PAID_ELSEWHERE');
  });
});

describe('releaseCharge', () => {
  it('changes nothing when the movement is not matched to a charge', async () => {
    const tx = txWith({ expectedChargeId: null });
    await releaseCharge(tx as never, HOUSEHOLD, 'tx-1');
    expect(tx.transaction.update).not.toHaveBeenCalled();
    expect(tx.expectedCharge.updateMany).not.toHaveBeenCalled();
    expect(tx.reviewItem.updateMany).not.toHaveBeenCalled();
  });

  it('reads the link inside the household only (no cross-household release)', async () => {
    const tx = txWith(null);
    await releaseCharge(tx as never, HOUSEHOLD, 'tx-1');
    expect(tx.transaction.findFirst).toHaveBeenCalledWith({
      where: { id: 'tx-1', householdId: HOUSEHOLD },
      select: { expectedChargeId: true },
    });
  });

  it('unlinks the movement, expects the charge again and closes the variance alert', async () => {
    const tx = txWith({ expectedChargeId: 'charge-9' });
    await releaseCharge(tx as never, HOUSEHOLD, 'tx-1');
    expect(tx.transaction.update).toHaveBeenCalledWith({ where: { id: 'tx-1' }, data: { expectedChargeId: null } });
    expect(tx.expectedCharge.updateMany).toHaveBeenCalledWith({
      where: { id: 'charge-9', status: 'MATCHED', rule: { householdId: HOUSEHOLD } },
      data: { status: 'EXPECTED' },
    });
    expect(tx.reviewItem.updateMany).toHaveBeenCalledWith({
      where: {
        householdId: HOUSEHOLD,
        subjectType: 'Transaction',
        subjectId: 'tx-1',
        discrepancy: { detectedByRule: 'expected-vs-actual-variance' },
        status: { in: ['OPEN', 'SNOOZED'] },
      },
      data: { status: 'RESOLVED', resolvedAt: expect.any(Date), resolution: AUTO_RESOLUTION },
    });
  });
});
