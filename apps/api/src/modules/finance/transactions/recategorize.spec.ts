import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

function build(opts: { kind?: string; categoryType?: string; householdOk?: boolean; similar?: Array<{ description: string }> } = {}) {
  const tx = {
    posting: {
      update: vi.fn(),
      findUniqueOrThrow: vi.fn(() => Promise.resolve({ categoryId: 'old', category: { name: 'Antiga' } })),
    },
    auditEvent: { create: vi.fn() },
    transactionRevision: { count: vi.fn(() => Promise.resolve(0)), create: vi.fn(() => Promise.resolve({})) },
    $queryRaw: vi.fn(() => Promise.resolve([])),
    transaction: { count: vi.fn(() => Promise.resolve(0)) },
  };
  const prisma = {
    transaction: {
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(
          opts.householdOk === false
            ? null
            : {
                id: 't1',
                kind: opts.kind ?? 'EXPENSE',
                description: 'PIX ENVIADO LOJA 111',
                postings: [
                  { id: 'p-acc', categoryId: null },
                  { id: 'p-cat', categoryId: 'old' },
                ],
                _h: where.householdId,
              },
        ),
      ),
      findMany: vi.fn(() => Promise.resolve(opts.similar ?? [{ description: 'PIX ENVIADO LOJA 222' }, { description: 'OUTRA COISA' }])),
    },
    category: {
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(where.householdId ? { id: 'new', name: 'Nova', type: opts.categoryType ?? 'EXPENSE' } : null),
      ),
    },
    categorizationRule: { findMany: vi.fn(() => Promise.resolve([])) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const service = new TransactionsService(
    prisma as unknown as PrismaService,
    {} as LedgerService,
    {} as CardsService,
    {} as RefundsService,
  );
  return { service, tx, prisma };
}

describe('TransactionsService.recategorize', () => {
  it('changes only the category posting and writes an audit event with before/after', async () => {
    const { service, tx, prisma } = build();
    const r = await service.recategorize('h1', 't1', 'new', 'u1');
    expect(r.changed).toBe(true);
    expect(tx.posting.update).toHaveBeenCalledWith({ where: { id: 'p-cat' }, data: { categoryId: 'new' } });
    const audit = tx.auditEvent.create.mock.calls[0]![0] as { data: { reason: string; changedFields: string[]; action: string } };
    expect(audit.data.action).toBe('transaction.recategorized');
    expect(audit.data.changedFields).toEqual(['categoryId']);
    // Identifiers are in the reason too (FIN-04): the names alone do not survive a rename.
    expect(audit.data.reason).toBe('Categoria: old (Antiga) → new (Nova)');
    expect((prisma.transaction.findFirst.mock.calls[0] as unknown as [{ where: { householdId: string } }])[0].where.householdId).toBe('h1');
  });

  it('refuses a category of the wrong type', async () => {
    const { service, tx } = build({ categoryType: 'INCOME' });
    await expect(service.recategorize('h1', 't1', 'new')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.posting.update).not.toHaveBeenCalled();
  });

  it('refuses transfers and transactions of another household', async () => {
    await expect(build({ kind: 'TRANSFER' }).service.recategorize('h1', 't1', 'new')).rejects.toBeInstanceOf(BadRequestException);
    await expect(build({ householdOk: false }).service.recategorize('h2', 't1', 'new')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('TransactionsService.proposeRule', () => {
  it('proposes a pattern without document numbers and counts similar movements, creating nothing', async () => {
    const { service, tx } = build();
    const r = (await service.proposeRule('h1', 't1')) as { proposal: { pattern: string; similarCount: number; categoryId: string } };
    expect(r.proposal.pattern).toBe('pix enviado loja');
    expect(r.proposal.similarCount).toBe(1);
    expect(r.proposal.categoryId).toBe('old');
    expect(tx.posting.update).not.toHaveBeenCalled();
  });

  it('says when the similar-movement count only covers the 2000 most recent movements', async () => {
    // RED before the fix: the count was returned without saying it was a floor.
    const { service } = build({ similar: Array.from({ length: 2001 }, (_, i) => ({ description: `PIX ENVIADO LOJA ${i}` })) });
    const r = (await service.proposeRule('h1', 't1')) as { proposal: { similarCount: number; truncated: boolean } };
    expect(r.proposal).toMatchObject({ similarCount: 2000, truncated: true });
  });
});
