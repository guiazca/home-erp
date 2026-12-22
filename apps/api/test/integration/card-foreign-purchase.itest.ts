/**
 * Credit card purchase in another currency (issue #2). Synthetic data only.
 *
 * The ledger keeps the billed amount, in the card's currency. The original amount
 * and currency are stored beside it, for information. No rate is applied to money.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** The household's own owner: these calls test the household boundary, not holder visibility. */
const OWNER = { role: 'OWNER', personId: null };

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '5000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const card = (await cards.create(h, { name: 'Cartão EUR', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
  const debt = async () => (await accounts.listWithBalances(h, OWNER)).find((a) => a.id === cardAccount)!.balance;
  return { ...H, h, bank, card, cardAccount, debt };
}

describe('issue #2: card purchase in another currency', () => {
  it('posts the billed EUR amount to the card and keeps the original BRL amount beside it', async () => {
    const W = await world('FX-1');
    const { id } = await transactions.createExpense(W.h, {
      cardId: W.card,
      categoryId: W.expenseCategoryId,
      amount: '18.50',
      currency: 'EUR',
      originalAmount: '100.00',
      originalCurrency: 'BRL',
      date: day('2026-11-04'),
      description: 'Compra no Brasil',
    });

    expect(await W.debt()).toBe('-18.500000');
    const row = await prisma.transaction.findUniqueOrThrow({ where: { id } });
    expect(row.originalAmount!.toFixed(2)).toBe('100.00');
    expect(row.originalCurrency).toBe('BRL');
  });

  it('shows the original amount on the statement detail', async () => {
    const W = await world('FX-2');
    await transactions.createExpense(W.h, {
      cardId: W.card,
      categoryId: W.expenseCategoryId,
      amount: '18.50',
      currency: 'EUR',
      originalAmount: '100.00',
      originalCurrency: 'BRL',
      date: day('2026-11-04'),
      description: 'Compra no Brasil',
    });
    const [statement] = await cards.listStatements(W.h, W.card, OWNER, day('2026-11-20'));
    const detail = await cards.statementDetail(W.h, statement!.id, OWNER, day('2026-11-20'));
    const foreign = detail.transactions.find((t) => t.description === 'Compra no Brasil')!;
    expect(foreign.amount).toBe('18.500000');
    expect(foreign.originalAmount).toBe('100.000000');
    expect(foreign.originalCurrency).toBe('BRL');
  });

  it('a purchase without an original currency keeps the null fields', async () => {
    const W = await world('FX-3');
    const { id } = await transactions.createExpense(W.h, {
      cardId: W.card,
      categoryId: W.expenseCategoryId,
      amount: '10.00',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'Compra local',
    });
    const row = await prisma.transaction.findUniqueOrThrow({ where: { id } });
    expect(row.originalAmount).toBeNull();
    expect(row.originalCurrency).toBeNull();
  });

  it('refuses an original amount on a bank account, writing nothing', async () => {
    const W = await world('FX-4');
    await expect(
      transactions.createExpense(W.h, {
        accountId: W.bank,
        categoryId: W.expenseCategoryId,
        amount: '18.50',
        currency: 'EUR',
        originalAmount: '100.00',
        originalCurrency: 'BRL',
        date: day('2026-11-04'),
        description: 'Conta bancária',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.transaction.count({ where: { householdId: W.h } })).toBe(0);
  });

  it('refuses an original currency equal to the card currency, or a half-filled pair', async () => {
    const W = await world('FX-5');
    const base = {
      cardId: W.card,
      categoryId: W.expenseCategoryId,
      amount: '18.50',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'x',
    };
    await expect(transactions.createExpense(W.h, { ...base, originalAmount: '20.00', originalCurrency: 'EUR' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(transactions.createExpense(W.h, { ...base, originalAmount: '20.00' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(transactions.createExpense(W.h, { ...base, originalCurrency: 'BRL' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(transactions.createExpense(W.h, { ...base, originalAmount: '0', originalCurrency: 'BRL' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(await prisma.transaction.count({ where: { householdId: W.h } })).toBe(0);
  });

  it('a repeated request with the same key and original amount returns the same movement', async () => {
    const W = await world('FX-6');
    const input = {
      cardId: W.card,
      categoryId: W.expenseCategoryId,
      amount: '18.50',
      currency: 'EUR',
      originalAmount: '100.00',
      originalCurrency: 'BRL',
      date: day('2026-11-04'),
      description: 'Compra repetida',
      idempotencyKey: 'fx-repeat-0001',
    };
    const first = await transactions.createExpense(W.h, input);
    const second = await transactions.createExpense(W.h, input);
    expect(second.id).toBe(first.id);
    expect(await prisma.transaction.count({ where: { householdId: W.h } })).toBe(1);
  });

  it('a repeated key with a different original amount is refused, never silently accepted', async () => {
    const W = await world('FX-7');
    const input = {
      cardId: W.card,
      categoryId: W.expenseCategoryId,
      amount: '18.50',
      currency: 'EUR',
      originalAmount: '100.00',
      originalCurrency: 'BRL',
      date: day('2026-11-04'),
      description: 'Compra alterada',
      idempotencyKey: 'fx-change-0001',
    };
    await transactions.createExpense(W.h, input);
    await expect(transactions.createExpense(W.h, { ...input, originalAmount: '120.00' })).rejects.toBeInstanceOf(ConflictException);
    await expect(
      transactions.createExpense(W.h, { ...input, originalAmount: undefined, originalCurrency: undefined }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.transaction.count({ where: { householdId: W.h } })).toBe(1);
  });

  it('another household cannot post a foreign purchase to this card', async () => {
    const A = await world('FX-8A');
    const B = await makeHousehold(prisma, 'FX-8B');
    await expect(
      transactions.createExpense(B.householdId, {
        cardId: A.card,
        categoryId: B.expenseCategoryId,
        amount: '18.50',
        currency: 'EUR',
        originalAmount: '100.00',
        originalCurrency: 'BRL',
        date: day('2026-11-04'),
        description: 'Intruso',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.transaction.count({ where: { householdId: B.householdId } })).toBe(0);
  });
});
