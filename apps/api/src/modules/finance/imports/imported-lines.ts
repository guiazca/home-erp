import type { Prisma } from '@prisma/client';
import { newId } from '../../../shared/id';
import { COUNTED_STATUS } from '../ledger/counted-movements';

const ACTIVE = { status: COUNTED_STATUS };

/**
 * Imported lines that still stand for a movement (D16): the one that created or
 * first took it, and any further one linked to it. Cancelling frees them.
 */
export const standingLines = {
  isImported: true,
  OR: [{ transaction: { is: ACTIVE } }, { link: { is: { transaction: ACTIVE } } }],
} satisfies Prisma.ImportedRecordWhereInput;

/** Movements that already hold a line of this account's statements. */
export const holdsLineOf = (accountId: string) =>
  ({
    OR: [{ importedRecord: { is: { batch: { accountId } } } }, { importedLinks: { some: { importedRecord: { batch: { accountId } } } } }],
  }) satisfies Prisma.TransactionWhereInput;

/**
 * Hands the lines of two reconciled movements to the one they became, so that
 * loading either statement again finds them.
 */
export async function carryImportedLines(
  tx: Prisma.TransactionClient,
  householdId: string,
  fromTransactionIds: string[],
  toTransactionId: string,
): Promise<void> {
  const records = await tx.importedRecord.findMany({
    where: {
      batch: { householdId },
      OR: [{ transaction: { is: { id: { in: fromTransactionIds } } } }, { link: { is: { transactionId: { in: fromTransactionIds } } } }],
    },
    select: { id: true },
  });
  for (const { id } of records) {
    await tx.importedRecordLink.upsert({
      where: { importedRecordId: id },
      create: { id: newId(), householdId, importedRecordId: id, transactionId: toTransactionId },
      update: { transactionId: toTransactionId },
    });
  }
}

/** Ids of the imported lines that stand for this movement, as the pairing needs to remember them. */
export async function importedRecordIdsOf(tx: Prisma.TransactionClient, householdId: string, transactionId: string): Promise<string[]> {
  const records = await tx.importedRecord.findMany({
    where: {
      batch: { householdId },
      OR: [{ transaction: { is: { id: transactionId } } }, { link: { is: { transactionId } } }],
    },
    select: { id: true },
  });
  return records.map((r) => r.id);
}
