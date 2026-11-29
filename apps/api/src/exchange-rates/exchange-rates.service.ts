import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import type { RateRow } from './rate-policy';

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
        data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action: 'exchange_rate.created', entityType: 'ReportingRate', entityId: id },
      });
      return created;
    });
    return this.present(row);
  }

  async list(householdId: string) {
    const rows = await this.prisma.reportingRate.findMany({
      where: { householdId },
      orderBy: [{ referenceDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return rows.map((r) => this.present(r));
  }

  /** Rates that may apply to movements between `from` and `to` (policy window included). */
  async forPeriod(householdId: string, from: Date, to: Date): Promise<RateRow[]> {
    const rows = await this.prisma.reportingRate.findMany({
      where: {
        householdId,
        referenceDate: { gte: new Date(from.getTime() - 31 * 86_400_000), lte: to },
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
