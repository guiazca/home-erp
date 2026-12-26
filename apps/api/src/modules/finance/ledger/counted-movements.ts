import { Prisma, type TransactionStatus } from '@prisma/client';

/**
 * Which movements count, in one place (financial audit, FIN-030): a cancelled one
 * is history and a planned one has not happened. Every total, list and match uses this.
 */
const UNCOUNTED: TransactionStatus[] = ['CANCELLED', 'PLANNED'];

/** For a Prisma filter: `status: COUNTED_STATUS`. */
export const COUNTED_STATUS = { notIn: UNCOUNTED } satisfies Prisma.EnumTransactionStatusFilter<'Transaction'>;

/** For a row already read. */
export const isCounted = (status: string) => !(UNCOUNTED as string[]).includes(status);

/** For a raw query, where `column` is the status of a movement. */
export const countedSql = (column: Prisma.Sql) => Prisma.sql`${column} NOT IN ('CANCELLED', 'PLANNED')`;
