import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

const H = '00000000-0000-4000-8000-00000000000a';
const TX = '00000000-0000-4000-8000-0000000000t1';
const POSTING = '00000000-0000-4000-8000-0000000000p1';
const OLD_CAT = '00000000-0000-4000-8000-0000000000o1';
const NEW_CAT = '00000000-0000-4000-8000-0000000000n1';

function makeService(status: string) {
  const revisionCreate = vi.fn((_args: { data: Record<string, unknown> }) => Promise.resolve({}));
  const auditCreate = vi.fn((_args: { data: Record<string, unknown> }) => Promise.resolve({}));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    posting: {
      findUniqueOrThrow: vi.fn(() => Promise.resolve({ categoryId: OLD_CAT, category: { name: 'Antiga' } })),
      update: vi.fn(() => Promise.resolve({})),
    },
    transaction: { count: vi.fn(() => Promise.resolve(0)) },
    transactionRevision: { count: vi.fn(() => Promise.resolve(0)), create: revisionCreate },
    auditEvent: { create: auditCreate },
  };
  const prisma = {
    transaction: {
      findFirst: vi.fn(() =>
        Promise.resolve({
          id: TX,
          kind: 'EXPENSE',
          status,
          postings: [{ id: POSTING, categoryId: OLD_CAT }],
        }),
      ),
    },
    category: {
      findFirst: vi.fn(() => Promise.resolve({ id: NEW_CAT, name: 'Nova', type: 'EXPENSE', isArchived: false })),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  const service = new TransactionsService(
    prisma as unknown as PrismaService,
    {} as LedgerService,
    {} as CardsService,
    {} as RefundsService,
  );
  return { service, revisionCreate, auditCreate };
}

describe('recategorize keeps its history (FIN-04)', () => {
  it('refuses to recategorize a cancelled movement', async () => {
    const { service } = makeService('CANCELLED');
    await expect(service.recategorize(H, TX, NEW_CAT, 'actor')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('writes a revision holding the previous category, so the history can be rebuilt', async () => {
    const { service, revisionCreate } = makeService('POSTED');

    await service.recategorize(H, TX, NEW_CAT, 'actor');

    const args = revisionCreate.mock.calls[0] as unknown as [{ data: { previousState: Record<string, unknown> } }] | undefined;
    expect(args?.[0].data.previousState).toMatchObject({ postingId: POSTING, categoryId: OLD_CAT });
  });

  it('names the categories by identifier in the audit trail, not only by their text', async () => {
    const { service, auditCreate } = makeService('POSTED');

    await service.recategorize(H, TX, NEW_CAT, 'actor');

    const args = auditCreate.mock.calls[0] as unknown as [{ data: { reason: string } }] | undefined;
    expect(args?.[0].data.reason).toContain(OLD_CAT);
    expect(args?.[0].data.reason).toContain(NEW_CAT);
  });
});
