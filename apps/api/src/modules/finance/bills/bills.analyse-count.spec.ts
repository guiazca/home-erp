import { describe, expect, it, vi } from 'vitest';
import { BillsService } from './bills.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/**
 * analyseBill reports how many alerts it raised. An alert that already existed is not raised
 * again, so the answer must be 0 for that case (FIN-15).
 */
function makeService(existingAlerts: number) {
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    discrepancy: { count: vi.fn(() => Promise.resolve(existingAlerts)), create: vi.fn(() => Promise.resolve({})) },
    reviewItem: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = {
    bill: {
      findFirstOrThrow: vi.fn(() =>
        Promise.resolve({
          totalAmount: { isNegative: () => false },
          provider: { name: 'Fornecedor Sintetico' },
          currency: 'EUR',
        }),
      ),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  const service = new BillsService(prisma as unknown as PrismaService);
  // A variance of 40 % is above the threshold, so the alert path is taken.
  vi.spyOn(service, 'compareBills').mockResolvedValue({
    totalDelta: '40.00',
    totalDeltaPercent: '40',
    consumptionEffect: '0.00',
    priceEffect: '40.00',
    taxEffect: '0.00',
    unexplained: '0.00',
    limitations: [],
    narrative: 'Subiu 40 %.',
  } as never);
  return { service, tx };
}

describe('BillsService.analyseBill count (FIN-15)', () => {
  it('reports one alert when it raised one', async () => {
    const { service, tx } = makeService(0);
    await expect(service.analyseBill('H', 'B')).resolves.toEqual({ discrepancies: 1 });
    expect(tx.discrepancy.create).toHaveBeenCalledOnce();
  });

  it('reports none when the alert already existed and nothing was raised', async () => {
    const { service, tx } = makeService(1);
    await expect(service.analyseBill('H', 'B')).resolves.toEqual({ discrepancies: 0 });
    expect(tx.discrepancy.create).not.toHaveBeenCalled();
  });
});
