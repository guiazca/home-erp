import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { LedgerService } from './ledger.service';
import type { PrismaService } from '../prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const CHECKING = '00000000-0000-4000-8000-0000000000c1';
const CARD_ACC = '00000000-0000-4000-8000-0000000000c2';
const CAT = '00000000-0000-4000-8000-0000000000d1';

type Acc = { id: string; status: 'ACTIVE' | 'ARCHIVED' | 'CLOSED'; type: string; name: string };

function makeLedger(accounts: Acc[]) {
  const txCreate = vi.fn();
  const client = {
    financialAccount: {
      count: vi.fn(({ where }: { where: { id: { in: string[] } } }) =>
        accounts.filter((a) => where.id.in.includes(a.id)).length,
      ),
    },
    // O estado é lido com SELECT … FOR SHARE (ver LedgerService.assertAccountsOpen).
    $queryRaw: vi.fn((_strings: TemplateStringsArray, ids: string[]) =>
      Promise.resolve(accounts.filter((a) => ids.includes(a.id))),
    ),
    category: { count: vi.fn(() => 1) },
    transaction: { create: txCreate },
    auditEvent: { create: vi.fn() },
  };
  const prisma = { $transaction: (fn: (c: typeof client) => unknown) => Promise.resolve(fn(client)) };
  return { ledger: new LedgerService(prisma as unknown as PrismaService), txCreate };
}

const expense = (accountId: string) => ({
  householdId: H,
  kind: 'EXPENSE' as const,
  description: 'x',
  date: new Date('2026-11-01'),
  postings: [
    { accountId, amount: '-10.00', currency: 'EUR' },
    { categoryId: CAT, amount: '10.00', currency: 'EUR' },
  ],
});

describe('Ledger: archived accounts', () => {
  it('accepts movements on an active account', async () => {
    const { ledger, txCreate } = makeLedger([{ id: CHECKING, status: 'ACTIVE', type: 'CHECKING', name: 'A' }]);
    await ledger.createTransaction(expense(CHECKING));
    expect(txCreate).toHaveBeenCalledOnce();
  });

  it('rejects new movements on an archived account and writes nothing', async () => {
    const { ledger, txCreate } = makeLedger([{ id: CHECKING, status: 'ARCHIVED', type: 'CHECKING', name: 'Velha' }]);
    await expect(ledger.createTransaction(expense(CHECKING))).rejects.toBeInstanceOf(BadRequestException);
    expect(txCreate).not.toHaveBeenCalled();
  });

  it('rejects movements on a closed account', async () => {
    const { ledger } = makeLedger([{ id: CHECKING, status: 'CLOSED', type: 'CHECKING', name: 'A' }]);
    await expect(ledger.createTransaction(expense(CHECKING))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a card purchase on an archived card account', async () => {
    const { ledger } = makeLedger([{ id: CARD_ACC, status: 'ARCHIVED', type: 'CREDIT_CARD', name: 'Visa' }]);
    await expect(ledger.createTransaction(expense(CARD_ACC))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still lets an archived card be paid off, but not from an archived account', async () => {
    const payment = (from: string) => ({
      householdId: H,
      kind: 'CARD_PAYMENT' as const,
      description: 'pay',
      date: new Date('2026-11-01'),
      postings: [
        { accountId: from, amount: '-10.00', currency: 'EUR' },
        { accountId: CARD_ACC, amount: '10.00', currency: 'EUR' },
      ],
    });
    const cardAcc: Acc = { id: CARD_ACC, status: 'ARCHIVED', type: 'CREDIT_CARD', name: 'Visa' };
    const ok = makeLedger([{ id: CHECKING, status: 'ACTIVE', type: 'CHECKING', name: 'A' }, cardAcc]);
    await ok.ledger.createTransaction(payment(CHECKING));
    expect(ok.txCreate).toHaveBeenCalledOnce();

    const bad = makeLedger([{ id: CHECKING, status: 'ARCHIVED', type: 'CHECKING', name: 'A' }, cardAcc]);
    await expect(bad.ledger.createTransaction(payment(CHECKING))).rejects.toBeInstanceOf(BadRequestException);
  });
});
