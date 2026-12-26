import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { sameRequest } from '../ledger/request-digest';
import { toDecimal, toMoneyString } from '../../../shared/money';

/**
 * Replays a transaction if the same idempotency key was used before.
 * Returns null if no previous transaction with this key exists.
 * Throws ConflictException if the key exists but with different data.
 */
export async function findIdempotentTransaction(
  prisma: PrismaService,
  householdId: string,
  idempotencyKey: string | undefined,
  expectedKind: 'EXPENSE' | 'INCOME' | 'TRANSFER',
  expectedDate: Date,
  expectedAccountLines: Array<[accountId: string, amount: string]>,
  expectedCategoryId?: string,
  /** Null when the purchase has no original currency: a stored one would then differ. */
  expectedOriginal: { amount: string; currency: string } | null = null,
  digest?: string,
  /** Senior review 01b FIN-108: a repeated key with other text is a different request, not a replay. */
  expectedText?: { description: string; notes?: string },
): Promise<{ id: string; cardStatementId?: string } | null> {
  if (!idempotencyKey) return null;

  const key = `transaction:${householdId}:${idempotencyKey}`;
  const found = await prisma.transaction.findFirst({
    where: { householdId, idempotencyKey: key },
    include: { postings: true },
  });

  if (!found) return null;

  // Validate that the shape matches, or reject the conflicting request
  const lines = (list: Array<[string, string]>) =>
    list
      .map(([account, amount]) => `${account}:${toMoneyString(amount)}`)
      .sort()
      .join('|');

  const actualAccountLines = found.postings.filter((p) => p.accountId).map((p) => [p.accountId!, p.amount.toString()] as [string, string]);

  // A row without an original currency has no original amount, whether the column is null or absent.
  const stored =
    found.originalCurrency && found.originalAmount ? { amount: found.originalAmount.toString(), currency: found.originalCurrency } : null;
  const originalSame =
    expectedOriginal === null
      ? stored === null
      : stored !== null &&
        stored.currency === expectedOriginal.currency &&
        new Prisma.Decimal(stored.amount).equals(toDecimal(expectedOriginal.amount).toString());

  const same =
    found.kind === expectedKind &&
    found.status !== 'CANCELLED' &&
    found.date.getTime() === expectedDate.getTime() &&
    (expectedCategoryId === undefined || found.postings.some((p) => p.categoryId === expectedCategoryId)) &&
    lines(expectedAccountLines) === lines(actualAccountLines) &&
    originalSame &&
    (expectedText === undefined || (found.description === expectedText.description && (found.notes ?? '') === (expectedText.notes ?? '')));

  if (!same || (digest !== undefined && !(await sameRequest(prisma, householdId, found.id, digest)))) {
    throw new ConflictException({ messageCode: 'TRANSACTION_MOVEMENT_FORM_ALREADY_RECORDED' });
  }

  // Return the existing transaction data
  return { id: found.id, ...(found.cardStatementId ? { cardStatementId: found.cardStatementId } : {}) };
}
