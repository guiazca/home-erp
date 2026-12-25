import { describe, expect, it, vi } from 'vitest';
import { TransactionsService } from './transactions.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import type { CardsService } from '../cards/cards.service';
import type { RefundsService } from '../refunds/refunds.service';

/**
 * FIN-112: a pesquisa por descrição trata `%` e `_` como wildcards do ILIKE
 * do Prisma. A lista tem de os tratar como texto (o mesmo que os candidatos
 * de reembolso, REF-LIKE).
 */
function build() {
  const findMany = vi.fn((_args: { where: { description?: unknown } }) => Promise.resolve([] as unknown[]));
  const prisma = {
    financialAccount: { findMany: vi.fn(() => Promise.resolve([])) },
    transaction: { findMany, findFirst: vi.fn(() => Promise.resolve(null)) },
  };
  const service = new TransactionsService(
    prisma as unknown as PrismaService,
    {} as LedgerService,
    {} as CardsService,
    {} as RefundsService,
  );
  return { service, findMany };
}

const viewer = { personId: null, role: 'OWNER' } as never;

describe('TransactionsService.list: pesquisa por descrição (FIN-112)', () => {
  it('escapa % e _ para os tratar como texto', async () => {
    const { service, findMany } = build();
    await service.list('h', viewer, { search: '100%' });
    expect(findMany.mock.calls[0]![0].where.description).toEqual({ contains: '100\\%', mode: 'insensitive' });
  });

  it('um _ isolado não vira wildcard', async () => {
    const { service, findMany } = build();
    await service.list('h', viewer, { search: '_' });
    expect(findMany.mock.calls[0]![0].where.description).toEqual({ contains: '\\_', mode: 'insensitive' });
  });

  it('texto sem caracteres especiais fica igual', async () => {
    const { service, findMany } = build();
    await service.list('h', viewer, { search: 'supermercado' });
    expect(findMany.mock.calls[0]![0].where.description).toEqual({ contains: 'supermercado', mode: 'insensitive' });
  });
});
