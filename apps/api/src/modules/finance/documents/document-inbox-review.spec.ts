import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { DocumentInboxService } from './document-inbox.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { TransactionsService } from '../transactions/transactions.service';

// Synthetic data only: no real NIF, number or total.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const ITEM = '00000000-0000-4000-8000-0000000000c1';
const USER = '00000000-0000-4000-8000-0000000000d1';
const ACCOUNT = '00000000-0000-4000-8000-0000000000e1';
const CATEGORY = '00000000-0000-4000-8000-0000000000f1';
const TX = '00000000-0000-4000-8000-0000000000a9';

const PENDING_ITEM = {
  id: ITEM,
  householdId: HOUSEHOLD,
  status: 'PENDING',
  documentNumber: 'FT SINT/1',
  documentType: 'FT',
  documentStatus: 'N',
  issuerNif: '999999990',
  documentDate: new Date('2026-12-01T00:00:00Z'),
  grossTotal: new Prisma.Decimal('123.00'),
};

function fakes(opts: { item?: typeof PENDING_ITEM | null; updated?: number } = {}) {
  const findFirst = vi.fn((_args: unknown) => Promise.resolve(opts.item === undefined ? PENDING_ITEM : opts.item));
  const updateMany = vi.fn((_args: unknown) => Promise.resolve({ count: opts.updated ?? 1 }));
  const audit = vi.fn((_args: unknown) => Promise.resolve({}));
  const prisma = {
    documentInboxItem: { findFirst, updateMany },
    auditEvent: { create: audit },
    // No similar movement is recorded in these cases.
    transaction: { findMany: vi.fn(() => Promise.resolve([])) },
    card: { findFirst: vi.fn(() => Promise.resolve({ accountId: ACCOUNT })) },
    // Approval is one transaction: the document state, the expense and the audit commit together (FIN-30).
    $transaction: vi.fn((fn: (t: unknown) => Promise<unknown>) => fn(prisma)),
  };
  const createExpense = vi.fn((_h: string, _input: unknown, _actor?: string) => Promise.resolve({ id: TX }));
  // Same spy for both: createExpenseInTx takes the transaction first, then the same arguments.
  const createExpenseInTx = vi.fn((_tx: unknown, h: string, input: unknown, actor?: string) => createExpense(h, input, actor));
  const transactions = { createExpense, createExpenseInTx };
  const service = new DocumentInboxService(prisma as unknown as PrismaService, transactions as unknown as TransactionsService);
  return { service, findFirst, updateMany, audit, createExpense };
}

describe('DocumentInboxService — approve (human review, ADR-0038)', () => {
  it('creates one expense from the item, with the chosen account and currency, and marks it imported', async () => {
    const f = fakes();
    const result = await f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, {
      accountId: ACCOUNT,
      categoryId: CATEGORY,
      currency: 'EUR',
    });

    expect(result).toEqual({ transactionId: TX, productIds: [] });
    expect(f.createExpense).toHaveBeenCalledTimes(1);
    const [household, input, actorId] = f.createExpense.mock.calls[0]! as unknown as [string, Record<string, unknown>, string];
    expect(household).toBe(HOUSEHOLD);
    expect(actorId).toBe(USER);
    expect(input).toMatchObject({
      accountId: ACCOUNT,
      categoryId: CATEGORY,
      amount: '123',
      currency: 'EUR',
      description: 'Fatura FT SINT/1',
      idempotencyKey: `inbox-${ITEM}`,
    });
    expect(input.cardId).toBeUndefined();
    expect((input.date as Date).toISOString()).toBe('2026-12-01T00:00:00.000Z');

    expect(f.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM, householdId: HOUSEHOLD, status: 'PENDING' },
      data: { status: 'IMPORTED' },
    });
    expect(f.audit).toHaveBeenCalledWith({
      data: expect.objectContaining({
        householdId: HOUSEHOLD,
        action: 'document_inbox.imported',
        entityType: 'DocumentInboxItem',
        entityId: ITEM,
        correlationId: TX,
        actorType: 'HUMAN',
      }),
    });
  });

  it('passes a card instead of an account when the user chooses a card', async () => {
    const CARD = '00000000-0000-4000-8000-0000000000e2';
    const f = fakes();
    await f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, { cardId: CARD, categoryId: CATEGORY, currency: 'EUR' });
    const input = f.createExpense.mock.calls[0]![1] as Record<string, unknown>;
    expect(input).toMatchObject({ cardId: CARD });
    expect(input.accountId).toBeUndefined();
  });

  it('refuses an item that is not pending in this household, and creates nothing', async () => {
    const f = fakes({ item: null });
    await expect(
      f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, { accountId: ACCOUNT, categoryId: CATEGORY, currency: 'EUR' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.createExpense).not.toHaveBeenCalled();
    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it('looks the item up only inside the caller household (isolation)', async () => {
    const f = fakes();
    await f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, {
      accountId: ACCOUNT,
      categoryId: CATEGORY,
      currency: 'EUR',
    });
    expect(f.findFirst).toHaveBeenCalledWith({
      where: { id: ITEM, householdId: HOUSEHOLD, status: 'PENDING' },
    });
  });

  it('refuses a credit note, a cancelled document or a non-positive total: none of them is an expense (senior review FIN-43)', async () => {
    const cases: Array<Partial<typeof PENDING_ITEM>> = [
      { documentType: 'NC' },
      { documentStatus: 'A' },
      { grossTotal: new Prisma.Decimal('-123.00') },
      { grossTotal: new Prisma.Decimal('0.00') },
    ];
    for (const item of cases) {
      const f = fakes({ item: { ...PENDING_ITEM, ...item } });
      await expect(
        f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, { accountId: ACCOUNT, categoryId: CATEGORY, currency: 'EUR' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(f.createExpense).not.toHaveBeenCalled();
    }
  });

  it('still approves a normal, positive invoice or debit note (FIN-43 A is strict, not blanket)', async () => {
    const cases: Array<Partial<typeof PENDING_ITEM>> = [
      { documentType: 'FR', documentStatus: 'N' },
      { documentType: 'ND', documentStatus: 'N' },
    ];
    for (const item of cases) {
      const f = fakes({ item: { ...PENDING_ITEM, ...item } });
      await expect(
        f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, { accountId: ACCOUNT, categoryId: CATEGORY, currency: 'EUR' }),
      ).resolves.toEqual({ transactionId: TX, productIds: [] });
      expect(f.createExpense).toHaveBeenCalledTimes(1);
    }
  });

  it('creates nothing when the document was rejected meanwhile: the state change comes first (FIN-30)', async () => {
    const f = fakes({ updated: 0 });
    await expect(
      f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, { accountId: ACCOUNT, categoryId: CATEGORY, currency: 'EUR' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.createExpense).not.toHaveBeenCalled();
    expect(f.audit).not.toHaveBeenCalled();
  });

  it('reports a conflict when the item stopped being pending during the import', async () => {
    const f = fakes({ updated: 0 });
    await expect(
      f.service.approve(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM, { accountId: ACCOUNT, categoryId: CATEGORY, currency: 'EUR' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('DocumentInboxService — reject (human review)', () => {
  it('marks a pending item as rejected, scoped to the household, and audits it', async () => {
    const f = fakes();
    const result = await f.service.reject(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM);
    expect(result).toEqual({ id: ITEM, status: 'REJECTED' });
    expect(f.updateMany).toHaveBeenCalledWith({
      where: { id: ITEM, householdId: HOUSEHOLD, status: 'PENDING' },
      data: { status: 'REJECTED' },
    });
    expect(f.audit).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'document_inbox.rejected', entityId: ITEM, householdId: HOUSEHOLD }),
    });
    expect(f.createExpense).not.toHaveBeenCalled();
  });

  it('returns not found for an item of another household or already reviewed', async () => {
    const f = fakes({ updated: 0 });
    await expect(f.service.reject(HOUSEHOLD, { userId: USER, actor: 'HUMAN' }, ITEM)).rejects.toBeInstanceOf(NotFoundException);
    expect(f.audit).not.toHaveBeenCalled();
  });
});
