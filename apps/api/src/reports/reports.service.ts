import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { civilDate, endOfMonth, startOfMonth } from '../shared/dates';
import { buildBalanceSummary, countTransferCandidates } from './balances';
import { buildAnnualReport } from './annual-report';
import { buildConsolidatedReport, type ReportTransaction } from './consolidated-report';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private async loadTransactions(householdId: string, from: Date, to: Date): Promise<ReportTransaction[]> {
    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId,
        kind: { in: ['EXPENSE', 'INCOME'] },
        status: { not: 'CANCELLED' },
        date: { gte: from, lte: to },
      },
      select: {
        kind: true,
        status: true,
        date: true,
        postings: {
          select: {
            accountId: true,
            categoryId: true,
            amount: true,
            currency: true,
            baseAmount: true,
            account: { select: { ownerMembershipId: true } },
            category: { select: { name: true } },
          },
        },
      },
    });
    return rows.map((t) => ({
      date: t.date,
      kind: t.kind,
      status: t.status,
      postings: t.postings.map((p) => ({
        accountId: p.accountId,
        accountOwnerId: p.account?.ownerMembershipId ?? null,
        categoryId: p.categoryId,
        categoryName: p.category?.name ?? null,
        amount: p.amount.toString(),
        currency: p.currency,
        baseAmount: p.baseAmount?.toString() ?? null,
      })),
    }));
  }

  async monthly(householdId: string, month: Date, ownerMembershipId?: string) {
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });
    const all = await this.loadTransactions(householdId, startOfMonth(month), endOfMonth(month));
    // Person view: transactions paid from accounts owned by that membership.
    const transactions = ownerMembershipId
      ? all.filter((t) => t.postings.some((p) => p.accountId !== null && p.accountOwnerId === ownerMembershipId))
      : all;
    return buildConsolidatedReport(transactions, household.baseCurrency);
  }

  /** Yearly report plus the previous year for comparison (one query over both years). */
  async annual(householdId: string, year: number) {
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });
    const transactions = await this.loadTransactions(
      householdId,
      civilDate(year - 1, 1, 1),
      civilDate(year, 12, 31),
    );
    return buildAnnualReport(transactions, year, household.baseCurrency);
  }

  /** Balances per account and net worth up to the end of the month, plus unpaired transfer candidates. */
  async balances(householdId: string, month: Date, ownerMembershipId?: string) {
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });
    const rows = await this.prisma.posting.findMany({
      where: {
        accountId: { not: null },
        ...(ownerMembershipId ? { account: { ownerMembershipId } } : {}),
        transaction: { householdId, status: { not: 'CANCELLED' }, date: { lte: endOfMonth(month) } },
      },
      select: {
        id: true,
        accountId: true,
        amount: true,
        currency: true,
        baseAmount: true,
        account: { select: { name: true, currency: true } },
        transaction: { select: { kind: true, date: true } },
      },
    });
    const summary = buildBalanceSummary(
      rows.map((p) => ({
        accountId: p.accountId!,
        accountName: p.account?.name ?? '',
        accountCurrency: p.account?.currency ?? p.currency,
        amount: p.amount.toString(),
        currency: p.currency,
        baseAmount: p.baseAmount?.toString() ?? null,
      })),
      household.baseCurrency,
    );
    const from = startOfMonth(month);
    const transferCandidateCount = countTransferCandidates(
      rows
        .filter((p) => ['EXPENSE', 'INCOME'].includes(p.transaction.kind) && p.transaction.date >= from)
        .map((p) => ({
          id: p.id,
          accountId: p.accountId!,
          date: p.transaction.date,
          amount: p.amount.toString(),
          currency: p.currency,
        })),
    );
    return { baseCurrency: household.baseCurrency, ...summary, transferCandidateCount };
  }
}
