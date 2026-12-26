import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { CardsService } from '../cards/cards.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { RefundsService } from '../refunds/refunds.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const TRANSFER = '00000000-0000-4000-8000-0000000000t1';

/**
 * A transfer that is the transfer of an active pair must not be cancelled directly: the pair's
 * originals would stay cancelled with no way back (senior review, 01b FIN-31). The user undoes the
 * pair instead, which restores the originals.
 */
function service(activePair: boolean, kind = 'TRANSFER') {
  const cancelInTx = vi.fn(() => Promise.resolve({ id: TRANSFER }));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    transaction: {
      findFirst: vi.fn(() => Promise.resolve({ id: TRANSFER, kind, status: 'POSTED', postings: [] })),
    },
    transferPair: { findFirst: vi.fn(() => Promise.resolve(activePair ? { id: 'pair-1' } : null)) },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)) };
  const s = new TransactionsService(prisma as unknown as PrismaService, {} as LedgerService, {} as CardsService, {} as RefundsService);
  (s as unknown as { cancelInTx: typeof cancelInTx }).cancelInTx = cancelInTx;
  return { s, cancelInTx, tx };
}

describe('cancelling a transfer of an active pair (FIN-31)', () => {
  it('refuses, and points to undoing the pair, while the pair is active', async () => {
    const { s, cancelInTx } = service(true);
    await expect(s.cancel(H, TRANSFER, 'engano', 'actor')).rejects.toBeInstanceOf(BadRequestException);
    expect(cancelInTx).not.toHaveBeenCalled();
  });

  it('refuses a card payment that came from a pair just the same (financial audit, FIN-019)', async () => {
    const { s, cancelInTx } = service(true, 'CARD_PAYMENT');
    await expect(s.cancel(H, TRANSFER, 'engano', 'actor')).rejects.toBeInstanceOf(BadRequestException);
    expect(cancelInTx).not.toHaveBeenCalled();
  });

  it('cancels an ordinary transfer that is not part of a pair', async () => {
    const { s, cancelInTx } = service(false);
    await s.cancel(H, TRANSFER, 'engano', 'actor');
    expect(cancelInTx).toHaveBeenCalledTimes(1);
  });
});
