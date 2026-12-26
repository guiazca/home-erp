import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

// Regression for senior review 01b FIN-113: repeating a correction whose response was lost found the
// original already cancelled and answered «not supported». The replacement is now named.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const ORIGINAL = '00000000-0000-4000-8000-0000000000e1';
const REPLACEMENT = '00000000-0000-4000-8000-0000000000e2';

const body = {
  accountId: '00000000-0000-4000-8000-0000000000a1',
  categoryId: '00000000-0000-4000-8000-0000000000c1',
  amount: '10.00',
  currency: 'EUR',
  date: new Date('2026-11-30'),
  description: 'Padaria',
  reason: 'valor errado',
};

function build(auditFindFirst: ReturnType<typeof vi.fn>) {
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    transaction: {
      findFirst: vi.fn(() => Promise.resolve({ id: ORIGINAL, kind: 'EXPENSE', status: 'CANCELLED', postings: [], cardStatementId: null })),
    },
    auditEvent: { findFirst: auditFindFirst },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;
  const service = new TransactionsService(
    prisma,
    { createTransaction: vi.fn() } as unknown as LedgerService,
    {} as CardsService,
    {} as RefundsService,
  );
  return { service };
}

describe('TransactionsService.correct on an already corrected movement (senior review 01b FIN-113)', () => {
  it('names the replacement when the original was cancelled by an earlier correction', async () => {
    const auditFindFirst = vi.fn().mockResolvedValueOnce({ correlationId: 'corr-1' }).mockResolvedValueOnce({ entityId: REPLACEMENT });
    const { service } = build(auditFindFirst);

    await expect(service.correct(HOUSEHOLD, ORIGINAL, body)).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_ALREADY_CORRECTED', messageParams: { replacementId: REPLACEMENT } },
    });
  });

  it('keeps refusing a plain cancellation that has no correction behind it', async () => {
    const auditFindFirst = vi.fn().mockResolvedValue(null);
    const { service } = build(auditFindFirst);

    await expect(service.correct(HOUSEHOLD, ORIGINAL, body)).rejects.toBeInstanceOf(BadRequestException);
  });
});
