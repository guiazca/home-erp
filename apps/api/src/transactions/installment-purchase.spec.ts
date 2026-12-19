import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { TransactionsService } from './transactions.service';
import { CardsService } from '../cards/cards.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import { formatIso, parseIso } from '../shared/dates';
import type { RefundsService } from '../refunds/refunds.service';

/**
 * 0.2.0: a 1.ª parcela entra na fatura do ciclo da compra (não na seguinte) e a
 * soma das parcelas é exata ao cêntimo.
 */
function build(closingDay = 20, dueDay = 28) {
  const statements = new Map<string, { id: string }>();
  const created: Array<{ date: Date; statementClosing: string; amount: string }> = [];
  const tx = {
    card: { findFirst: vi.fn(() => Promise.resolve({ accountId: 'cacc', closingDay, dueDay, currency: 'EUR' })) },
    category: { findFirst: vi.fn(() => Promise.resolve({ type: 'EXPENSE' })) },
    cardStatement: {
      findUniqueOrThrow: vi.fn(({ where }: { where: { cardId_closingDate: { closingDate: Date } } }) => {
        const found = statements.get(formatIso(where.cardId_closingDate.closingDate));
        return found ? Promise.resolve(found) : Promise.reject(new Error('not found'));
      }),
    },
    // INSERT ... ON CONFLICT DO NOTHING: valores na ordem (id, cardId, início, fim, fecho, vencimento, moeda).
    $executeRaw: vi.fn((_sql: unknown, id: string, _card: string, _start: Date, _end: Date, closing: Date) => {
      if (!statements.has(formatIso(closing))) statements.set(formatIso(closing), { id });
      return Promise.resolve(1);
    }),
    installmentPlan: { create: vi.fn(() => Promise.resolve({})) },
    installment: { create: vi.fn(() => Promise.resolve({})) },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;
  const cards = new CardsService(prisma);
  // One recalculation per plan (PRF-003): the purchase no longer recalculates per installment.
  vi.spyOn(cards, 'recalculateCard').mockResolvedValue();
  vi.spyOn(cards, 'lockCard').mockResolvedValue();
  const ledger = {
    createTransaction: vi.fn((input: { date: Date; cardStatementId: string; postings: Array<{ amount: string }> }) => {
      const closing = [...statements.entries()].find(([, v]) => v.id === input.cardStatementId)![0];
      created.push({ date: input.date, statementClosing: closing, amount: input.postings[1]!.amount });
      return Promise.resolve('t');
    }),
  } as unknown as LedgerService;
  const service = new TransactionsService(prisma, ledger, cards, {} as RefundsService);
  return { service, created };
}

const base = { cardId: 'c', categoryId: 'k', currency: 'EUR', description: 'Portátil' };

describe('createInstallmentPurchase — ciclo da fatura', () => {
  it('compra a 10/11 com fecho a 20/11: 1.ª parcela na fatura que fecha em novembro', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase('h', { ...base, totalAmount: '300.00', installmentCount: 3, purchaseDate: parseIso('2026-11-10') });
    expect(created.map((c) => c.statementClosing)).toEqual(['2026-11-20', '2026-12-20', '2027-01-20']);
  });

  it('compra a 25/11 com fecho a 20/11: 1.ª parcela na fatura de dezembro', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase('h', { ...base, totalAmount: '300.00', installmentCount: 2, purchaseDate: parseIso('2026-11-25') });
    expect(created.map((c) => c.statementClosing)).toEqual(['2026-12-20', '2027-01-20']);
  });

  it('compra no dia do fecho entra na fatura que fecha nesse dia', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase('h', { ...base, totalAmount: '100.00', installmentCount: 1, purchaseDate: parseIso('2026-11-20') });
    expect(created[0]!.statementClosing).toBe('2026-11-20');
  });

  it('a soma das parcelas é exata (100,00 / 3)', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase('h', { ...base, totalAmount: '100.00', installmentCount: 3, purchaseDate: parseIso('2026-11-10') });
    const sum = created.reduce((a, c) => a.plus(c.amount), new Prisma.Decimal(0));
    expect(sum.toFixed(2)).toBe('100.00');
    expect(created.map((c) => new Prisma.Decimal(c.amount).toFixed(2)).sort()).toEqual(['33.33', '33.33', '33.34']);
  });

  it('permite ajustar explicitamente a fatura da 1.ª parcela', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase('h', { ...base, totalAmount: '200.00', installmentCount: 2, purchaseDate: parseIso('2026-11-10'), firstStatementMonth: '2026-12' });
    expect(created.map((c) => c.statementClosing)).toEqual(['2026-12-20', '2027-01-20']);
  });
});
