import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { LedgerService, type CreateTransactionInput } from './ledger.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/**
 * Partida dobrada, exercitada pelo serviço real (FIN-T01).
 *
 * `createTransaction` valida o equilíbrio antes de tocar na base de dados, por
 * isso um pedido inválido é recusado com o `messageCode` exato sem precisar de
 * um cliente de base de dados. Os casos válidos passam pelo lote, com um cliente
 * falso que aceita as escritas.
 */

const H = '00000000-0000-4000-8000-00000000000a';
const CHECKING = '00000000-0000-4000-8000-0000000000c1';
const CAT = '00000000-0000-4000-8000-0000000000d1';
const ACTOR = '00000000-0000-4000-8000-0000000000a1';

type Line = CreateTransactionInput['postings'][number];

function input(postings: Line[]): CreateTransactionInput {
  return {
    householdId: H,
    kind: 'EXPENSE',
    description: 'teste de equilíbrio',
    date: new Date('2026-11-01'),
    postings,
    actorId: ACTOR,
  };
}

async function refusalOf(postings: Line[]): Promise<{ messageCode: string; messageParams?: unknown }> {
  const ledger = new LedgerService({} as unknown as PrismaService);
  const error = await ledger.createTransaction(input(postings)).then(
    () => {
      throw new Error('expected the ledger to refuse the postings');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  return (error as BadRequestException).getResponse() as { messageCode: string; messageParams?: unknown };
}

function acceptingBatchClient() {
  return {
    financialAccount: { count: vi.fn(() => 1) },
    $queryRaw: vi.fn(() => Promise.resolve([{ id: CHECKING, status: 'ACTIVE', type: 'CHECKING', name: 'A' }])),
    category: { count: vi.fn(() => 1) },
    transaction: { createMany: vi.fn(() => Promise.resolve({ count: 1 })) },
    posting: { createMany: vi.fn(() => Promise.resolve({ count: 2 })) },
    auditEvent: { createMany: vi.fn(() => Promise.resolve({ count: 1 })) },
  };
}

describe('LedgerService balance rule (partida dobrada)', () => {
  it('accepts a balanced expense: account against category (control)', async () => {
    const ledger = new LedgerService({} as unknown as PrismaService);
    const client = acceptingBatchClient();
    await expect(
      ledger.createTransactionsBatch(
        [
          input([
            { accountId: CHECKING, amount: '-127.45', currency: 'EUR' },
            { categoryId: CAT, amount: '127.45', currency: 'EUR' },
          ]),
        ],
        client as never,
      ),
    ).resolves.toHaveLength(1);
  });

  it('refuses a one-cent imbalance with the currency and the difference', async () => {
    const refusal = await refusalOf([
      { accountId: CHECKING, amount: '-127.45', currency: 'EUR' },
      { categoryId: CAT, amount: '127.46', currency: 'EUR' },
    ]);
    expect(refusal.messageCode).toBe('LEDGER_CURRENCY_NOT_BALANCED');
    expect(refusal.messageParams).toMatchObject({ currency: 'EUR' });
  });

  it('balances each currency on its own: a two-currency transfer that closes in both is accepted (control)', async () => {
    const ledger = new LedgerService({} as unknown as PrismaService);
    const client = acceptingBatchClient();
    await expect(
      ledger.createTransactionsBatch(
        [
          input([
            { accountId: CHECKING, amount: '-1000.00', currency: 'EUR' },
            { categoryId: CAT, amount: '1000.00', currency: 'EUR' },
            { accountId: CHECKING, amount: '6180.00', currency: 'BRL' },
            { categoryId: CAT, amount: '-6180.00', currency: 'BRL' },
          ]),
        ],
        client as never,
      ),
    ).resolves.toHaveLength(1);
  });

  it('refuses an imbalance in one currency even when the grand total would net to zero', async () => {
    const refusal = await refusalOf([
      { accountId: CHECKING, amount: '-1000.00', currency: 'EUR' },
      { categoryId: CAT, amount: '1000.00', currency: 'EUR' },
      { accountId: CHECKING, amount: '6180.00', currency: 'BRL' },
      { categoryId: CAT, amount: '-6179.00', currency: 'BRL' },
    ]);
    expect(refusal.messageCode).toBe('LEDGER_CURRENCY_NOT_BALANCED');
    expect(refusal.messageParams).toMatchObject({ currency: 'BRL' });
  });

  it('refuses a single line: a transaction needs at least two', async () => {
    const refusal = await refusalOf([{ accountId: CHECKING, amount: '-10.00', currency: 'EUR' }]);
    expect(refusal.messageCode).toBe('LEDGER_LINES_MIN');
  });

  it('refuses a line with a zero amount, even when the other lines balance', async () => {
    const refusal = await refusalOf([
      { accountId: CHECKING, amount: '0.00', currency: 'EUR' },
      { categoryId: CAT, amount: '0.00', currency: 'EUR' },
    ]);
    expect(refusal.messageCode).toBe('LEDGER_LINE_ZERO_AMOUNT');
  });

  it('refuses a line that names both an account and a category', async () => {
    const refusal = await refusalOf([
      { accountId: CHECKING, categoryId: CAT, amount: '-10.00', currency: 'EUR' },
      { categoryId: CAT, amount: '10.00', currency: 'EUR' },
    ]);
    expect(refusal.messageCode).toBe('LEDGER_LINE_TARGET_EXCLUSIVE');
  });

  it('refuses a line that names neither an account nor a category', async () => {
    const refusal = await refusalOf([
      { amount: '-10.00', currency: 'EUR' },
      { categoryId: CAT, amount: '10.00', currency: 'EUR' },
    ]);
    expect(refusal.messageCode).toBe('LEDGER_LINE_TARGET_EXCLUSIVE');
  });
});
