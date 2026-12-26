import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { newId } from '../../../shared/id';

/** Checks and writes shared by the services that record movements. */

/** O movimento tem de ser na moeda da conta onde é lançado (nunca uma moeda diferente em silêncio). */
export async function assertAccountCurrency(
  tx: Prisma.TransactionClient,
  householdId: string,
  accountId: string,
  currency: string,
): Promise<void> {
  const account = await tx.financialAccount.findFirst({
    where: { id: accountId, householdId },
    select: { currency: true },
  });
  if (!account) throw new NotFoundException({ messageCode: 'TRANSACTION_ACCOUNT_NOT_FOUND' });
  if (account.currency.toUpperCase() !== currency.toUpperCase()) {
    throw new BadRequestException({
      messageCode: 'TRANSACTION_MOVEMENT_CURRENCY_NOT_ACCOUNT_CURRENCY',
      messageParams: { currency: currency.toUpperCase(), accountCurrency: account.currency },
    });
  }
}

/** Despesas só aceitam categorias de despesa; receitas, categorias de receita. */
export async function assertCategoryType(
  tx: Prisma.TransactionClient,
  householdId: string,
  categoryId: string,
  type: 'EXPENSE' | 'INCOME',
): Promise<void> {
  const category = await tx.category.findFirst({
    where: { id: categoryId, householdId },
    select: { type: true, isArchived: true },
  });
  if (!category) throw new NotFoundException({ messageCode: 'TRANSACTION_CATEGORY_NOT_FOUND' });
  if (category.isArchived) throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ARCHIVED' });
  if (category.type !== type) {
    throw new BadRequestException(
      type === 'EXPENSE'
        ? { messageCode: 'TRANSACTION_CATEGORY_EXPENSE_TYPE_MISMATCH' }
        : { messageCode: 'TRANSACTION_CATEGORY_INCOME_TYPE_MISMATCH' },
    );
  }
}

export async function upsertMerchant(tx: Prisma.TransactionClient, householdId: string, name: string): Promise<string> {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
  // ON CONFLICT DO NOTHING, then read: a concurrent writer of the same new name
  // makes this one wait and reuse its row instead of failing on the unique index.
  await tx.merchant.createMany({
    data: [{ id: newId(), householdId, name: name.trim(), normalizedName: normalized }],
    skipDuplicates: true,
  });
  const merchant = await tx.merchant.findUniqueOrThrow({
    where: { householdId_normalizedName: { householdId, normalizedName: normalized } },
    select: { id: true },
  });
  return merchant.id;
}

/**
 * Dois pedidos com a mesma chave em simultâneo: o segundo perde na restrição única
 * (P2002 em idempotencyKey). Nesse caso repete-se o replay normal, com a mesma
 * verificação de conflito, e devolve-se a transação que o primeiro gravou.
 */
export async function replayOnKeyRace<T>(attempt: () => Promise<T>, replay: () => Promise<T | null>): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    const raced =
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002' &&
      JSON.stringify(error.meta?.target ?? '').includes('idempotencyKey');
    if (!raced) throw error;
    const existing = await replay();
    if (existing) return existing;
    throw error;
  }
}
