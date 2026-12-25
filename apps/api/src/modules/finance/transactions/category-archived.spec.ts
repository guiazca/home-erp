import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

const H = '00000000-0000-4000-8000-00000000000a';
const CATEGORY = '00000000-0000-4000-8000-0000000000c1';

/** The guard that every new movement goes through, given one category row. */
function guard(category: { type: string; isArchived: boolean }) {
  const service = new TransactionsService({} as PrismaService, {} as LedgerService, {} as CardsService, {} as RefundsService);
  const tx = { category: { findFirst: vi.fn(() => Promise.resolve(category)) } };
  const check = (service as unknown as { assertCategoryType: (...a: unknown[]) => Promise<void> }).assertCategoryType.bind(service);
  return () => check(tx, H, CATEGORY, 'EXPENSE');
}

describe('movements and archived categories (FIN-19)', () => {
  it('refuses a movement filed under an archived category', async () => {
    await expect(guard({ type: 'EXPENSE', isArchived: true })()).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a movement under an active category of the right type', async () => {
    await expect(guard({ type: 'EXPENSE', isArchived: false })()).resolves.toBeUndefined();
  });
});
