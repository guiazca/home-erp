import { describe, expect, it, vi } from 'vitest';
import { RefundsService } from './refunds.service';

const amount = (value: string) => ({ toString: () => value });

const credit = {
  id: 'credit-1',
  kind: 'INCOME',
  status: 'CLEARED',
  date: new Date('2026-12-01'),
  description: 'Reembolso',
  reversalOfId: null,
  merchantId: null,
  postings: [{ accountId: 'acc-1', categoryId: null, amount: amount('10'), currency: 'BRL' }],
  refundsGiven: [],
};

function expense(i: number) {
  return {
    id: `exp-${i}`,
    kind: 'EXPENSE',
    status: 'CLEARED',
    date: new Date('2026-11-30'),
    description: `Compra ${i}`,
    reversalOfId: null,
    merchantId: null,
    merchant: null,
    postings: [{ accountId: 'acc-1', categoryId: 'cat-1', amount: amount('10'), currency: 'BRL' }],
    reversals: [],
    refundsReceived: [],
    installment: null,
  };
}

function serviceWith(rows: unknown[]) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const prisma = {
    transaction: {
      findFirst: vi.fn().mockResolvedValue(credit),
      findMany,
    },
  };
  return { service: new RefundsService(prisma as never), findMany };
}

describe('RefundsService.candidates truncation', () => {
  it('reads at most 500 expenses and says the list is partial when the cap is reached', async () => {
    // 500 rows come back, but only two are still refundable: the list shown is
    // short, yet older expenses were never read, so it must still say it is partial.
    const rows = Array.from({ length: 500 }, (_, i) =>
      i < 2 ? expense(i) : { ...expense(i), refundsReceived: [{ amount: amount('10') }] },
    );
    const { service, findMany } = serviceWith(rows);

    const result = await service.candidates('hh-1', 'credit-1', { role: 'OWNER', personId: null });

    expect(findMany.mock.calls[0]![0].take).toBe(500);
    expect(result.items).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });

  it('is not partial when every candidate fits', async () => {
    const rows = Array.from({ length: 3 }, (_, i) => expense(i));
    const { service } = serviceWith(rows);

    const result = await service.candidates('hh-1', 'credit-1', { role: 'OWNER', personId: null });

    expect(result.truncated).toBe(false);
    expect(result.items).toHaveLength(3);
  });
});
