import type { Prisma } from '@prisma/client';

/** The scalar fields a movement may hold, as they were before a change (issue #112, item 2). */
export interface MovementLike {
  status: string;
  kind: string;
  description: string;
  notes: string | null;
  date: Date;
  bookedDate: Date | null;
  originalTimestamp: Date | null;
  originalTimezone: string | null;
  merchantId: string | null;
  tags: string[];
  provenance: string;
  installmentId: string | null;
  cardStatementId: string | null;
  expectedChargeId: string | null;
  importedRecordId: string | null;
  billId: string | null;
  responsiblePersonId: string | null;
  reversalOfId: string | null;
  benefitValidUntil: Date | null;
  originalAmount: { toString(): string } | null;
  originalCurrency: string | null;
  postings: Array<{
    accountId: string | null;
    categoryId: string | null;
    amount: { toString(): string };
    currency: string;
    baseAmount: { toString(): string } | null;
    baseCurrency: string | null;
    exchangeRateId: string | null;
    memo: string | null;
  }>;
}

/**
 * Full state of a movement, stored in its revision before a change. Stored as JSON,
 * so dates are ISO strings and decimals are strings. Nothing here is a secret: the
 * same fields are already readable from the movement itself.
 */
export function snapshotOf(t: MovementLike): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify({
      status: t.status,
      kind: t.kind,
      description: t.description,
      notes: t.notes,
      date: t.date,
      bookedDate: t.bookedDate,
      originalTimestamp: t.originalTimestamp,
      originalTimezone: t.originalTimezone,
      merchantId: t.merchantId,
      tags: t.tags,
      provenance: t.provenance,
      installmentId: t.installmentId,
      cardStatementId: t.cardStatementId,
      expectedChargeId: t.expectedChargeId,
      importedRecordId: t.importedRecordId,
      billId: t.billId,
      responsiblePersonId: t.responsiblePersonId,
      reversalOfId: t.reversalOfId,
      benefitValidUntil: t.benefitValidUntil,
      originalAmount: t.originalAmount?.toString() ?? null,
      originalCurrency: t.originalCurrency,
      postings: t.postings.map((p) => ({
        accountId: p.accountId,
        categoryId: p.categoryId,
        amount: p.amount.toString(),
        currency: p.currency,
        baseAmount: p.baseAmount?.toString() ?? null,
        baseCurrency: p.baseCurrency,
        exchangeRateId: p.exchangeRateId,
        memo: p.memo,
      })),
    }),
  ) as Prisma.InputJsonValue;
}
