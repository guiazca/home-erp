import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { fileDuplicateRule, StandingCopy } from './duplicate-rule';
import { holdsLineOf, standingLines } from './imported-lines';
import { ruleContent } from './import-reading';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

export type FileRule = ReturnType<typeof fileDuplicateRule>;

/**
 * Limits of the transaction that books one line. It may queue behind another confirmation
 * of the same account, so it gets more than the default five seconds (FIN-015).
 */
export const LINE_TRANSACTION = { maxWait: 10_000, timeout: 30_000 };

/** How far apart two records of one payment can be dated. */
export const around = (date: Date) => ({
  gte: new Date(date.getTime() - 5 * 86_400_000),
  lte: new Date(date.getTime() + 5 * 86_400_000),
});

/**
 * Counts one booked line on its batch and audits it, in the caller's transaction.
 * Which declaration answers a duplicate refusal is decided by its catalog code
 * (the web reads the code, not the text): an imported line answers with
 * `separateMovement`; a recorded payment or expense with `notRecordedMovement`.
 */
export async function countLine(
  tx: Prisma.TransactionClient,
  householdId: string,
  batchId: string,
  recordId: string,
  actorId?: string,
): Promise<void> {
  // The batch is filtered by household too: a batch id from another household counts as not found (L1-02).
  const counted = await tx.importBatch.updateMany({
    where: { id: batchId, householdId },
    data: { importedRecords: { increment: 1 } },
  });
  if (counted.count !== 1) throw new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' });
  await tx.auditEvent.create({
    data: {
      ...auditStamp(),
      householdId,
      actorType: actorTypeOf(actorId),
      actorId,
      action: 'import.line_confirmed',
      entityType: 'ImportBatch',
      entityId: batchId,
      reason: `importedRecord=${recordId}`,
    },
  });
}

/**
 * An equal movement of the account, within three days, recorded after the file
 * was previewed and standing for none of its statement lines. What this
 * confirmation books holds a line, so it never counts.
 */
export async function recordedSince(
  tx: Prisma.TransactionClient,
  householdId: string,
  accountId: string,
  amount: Prisma.Decimal,
  date: Date,
  since: Date,
): Promise<boolean> {
  const found = await tx.posting.count({
    where: {
      accountId,
      amount,
      transaction: {
        householdId,
        status: COUNTED_STATUS,
        date: {
          gte: new Date(date.getTime() - 3 * 86_400_000),
          lte: new Date(date.getTime() + 3 * 86_400_000),
        },
        createdAt: { gt: since },
        NOT: holdsLineOf(accountId),
      },
    },
  });
  return found > 0;
}

/** Step 1: one queue per account for what imports write, always taken sorted by id. */
export async function lockImportQueues(tx: Prisma.TransactionClient, ...accountIds: string[]): Promise<void> {
  for (const accountId of [...new Set(accountIds)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import:${accountId}`}))`;
  }
}

/** Step 2: the row cancelling a movement takes. */
export async function lockMovement(tx: Prisma.TransactionClient, householdId: string, transactionId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
}

/**
 * Step 5, one account only: conflicts with the FOR SHARE the ledger takes for
 * every new movement, and not with the key locks of foreign keys.
 */
export async function lockAccountRow(tx: Prisma.TransactionClient, householdId: string, accountId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM finance.financial_accounts WHERE id = ${accountId}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
}

/**
 * One event for a booked line: that a check was overridden, or else that the
 * person declared another movement although no check needed it.
 */
export async function auditDeclaration(
  tx: Prisma.TransactionClient,
  householdId: string,
  batchId: string,
  recordId: string,
  overridden: boolean,
  declarations: { separateMovement?: boolean; notRecordedMovement?: boolean },
  actorId?: string,
): Promise<void> {
  if (!overridden && !declarations.separateMovement && !declarations.notRecordedMovement) return;
  await tx.auditEvent.create({
    data: {
      ...auditStamp(),
      householdId,
      actorType: actorTypeOf(actorId),
      actorId,
      action: overridden ? 'import.duplicate_overridden' : 'import.duplicate_declared',
      entityType: 'ImportBatch',
      entityId: batchId,
      reason: `importedRecord=${recordId}`,
    },
  });
}

/**
 * Imported lines of the account that still stand for a movement and could be
 * one of these: same date and value, or same bank identifier. Cancelled
 * movements do not count.
 */
export async function standingCopies(
  client: Prisma.TransactionClient,
  householdId: string,
  accountId: string,
  batchId: string,
  accountCurrency: string,
  lines: Array<{ parsedDate: Date | null; externalId: string | null }>,
): Promise<StandingCopy[]> {
  const dates = [...new Set(lines.flatMap((l) => (l.parsedDate ? [l.parsedDate.getTime()] : [])))].map((t) => new Date(t));
  const ids = [...new Set(lines.flatMap((l) => (l.externalId ? [l.externalId] : [])))];
  const rows = await client.importedRecord.findMany({
    where: {
      batch: { householdId, accountId },
      AND: [standingLines, { OR: [{ parsedDate: { in: dates } }, { externalId: { in: ids } }] }],
    },
    orderBy: [{ batchId: 'asc' }, { lineNumber: 'asc' }],
  });
  return rows.map((r) => ({
    ...ruleContent(r, accountCurrency),
    sameBatch: r.batchId === batchId,
  }));
}

/**
 * A movement of this account with the same amount within ±3 days that is not
 * yet the line of an import: «SINCE_PREVIEW» when one was booked after the
 * preview, «BEFORE_PREVIEW» when it was already there. Null when there is none.
 */
export async function recordedNear(
  tx: Prisma.TransactionClient,
  householdId: string,
  accountId: string,
  amount: Prisma.Decimal,
  date: Date,
  since: Date,
): Promise<'SINCE_PREVIEW' | 'BEFORE_PREVIEW' | null> {
  const rows = await tx.posting.findMany({
    where: {
      accountId,
      amount,
      transaction: {
        householdId,
        status: COUNTED_STATUS,
        date: {
          gte: new Date(date.getTime() - 3 * 86_400_000),
          lte: new Date(date.getTime() + 3 * 86_400_000),
        },
        NOT: holdsLineOf(accountId),
      },
    },
    select: { transaction: { select: { createdAt: true } } },
  });
  if (rows.length === 0) return null;
  return rows.some((r) => r.transaction.createdAt > since) ? 'SINCE_PREVIEW' : 'BEFORE_PREVIEW';
}
