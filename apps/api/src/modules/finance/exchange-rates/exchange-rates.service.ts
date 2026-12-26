import { RATE_MAX_AGE_DAYS } from './rate-policy';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import type { RateRow } from './rate-policy';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

@Injectable()
export class ExchangeRatesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Append-only: a correction is a new record for the same pair and date. */
  async create(
    householdId: string,
    input: {
      fromCurrency: string;
      toCurrency: string;
      rate: string;
      referenceDate: Date;
      source: string;
      note?: string;
    },
    actorId?: string,
  ) {
    const id = newId();
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.reportingRate.create({
        data: {
          id,
          householdId,
          fromCurrency: input.fromCurrency,
          toCurrency: input.toCurrency,
          rate: input.rate,
          referenceDate: input.referenceDate,
          source: input.source,
          note: input.note,
        },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'exchange_rate.created',
          changes: auditChanges(null, input, ['fromCurrency', 'toCurrency', 'rate', 'referenceDate', 'source']),
          entityType: 'ReportingRate',
          entityId: id,
        },
      });
      return created;
    });
    return this.present(row);
  }

  /** Página por cursor. Um cursor de outro household devolve uma página vazia (sem revelar nada). */
  async list(householdId: string, opts: { cursor?: string | null; limit?: number } = {}) {
    const size = pageSize(opts.limit);
    if (opts.cursor) {
      const owned = await this.prisma.reportingRate.findFirst({
        where: { id: opts.cursor, householdId },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.reportingRate.findMany({
      where: { householdId },
      // `id` last makes the order total, so a cursor never skips or repeats rows.
      orderBy: [{ referenceDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      ...cursorTake(size, opts.cursor),
    });
    const page = toCursorPage(rows, size);
    return { items: page.items.map((r) => this.present(r)), nextCursor: page.nextCursor };
  }

  /** Rates that may apply to movements between `from` and `to` (policy window included). */
  async forPeriod(householdId: string, from: Date, to: Date): Promise<RateRow[]> {
    const rows = await this.prisma.reportingRate.findMany({
      where: {
        householdId,
        referenceDate: { gte: new Date(from.getTime() - RATE_MAX_AGE_DAYS * 86_400_000), lte: to },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      fromCurrency: r.fromCurrency,
      toCurrency: r.toCurrency,
      rate: r.rate.toString(),
      referenceDate: r.referenceDate,
      source: r.source,
      createdAt: r.createdAt,
    }));
  }

  private present(r: {
    id: string;
    fromCurrency: string;
    toCurrency: string;
    rate: { toString(): string };
    referenceDate: Date;
    source: string;
    note: string | null;
    createdAt: Date;
  }) {
    return {
      id: r.id,
      fromCurrency: r.fromCurrency,
      toCurrency: r.toCurrency,
      rate: r.rate.toString(),
      referenceDate: r.referenceDate.toISOString().slice(0, 10),
      source: r.source,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
