import type { TransactionKind } from '@prisma/client';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';
import { add, toDecimal, toMoneyString } from '../../../shared/money';
import { householdToday } from '../../../shared/household-today';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { applyReportingRates, RATE_MAX_AGE_DAYS } from '../exchange-rates/rate-policy';
import { textOrCode } from '../../../shared/error-catalog';
import { civilDate, endOfMonth, startOfMonth } from '../../../shared/dates';
import { buildBalanceSummaryFromTotals, countTransferCandidates, type BalanceTotal } from './balances';
import { applyRefundLinks } from '../refunds/refund-effects';
import { loadRefundEffects } from '../refunds/refund-reads';
import { hiddenAccountIds, noHiddenPostings, visibleAccountsWhere, type Viewer } from '../../../platform/visibility/holder-visibility';
import { buildAnnualReport } from './annual-report';
import { likeLiteral } from '../../../shared/like';
import { closedAccountEnds, goneBy } from '../accounts/account-lifetime';
import { buildAnnualCsv, buildSimpleTransactionsCsv, buildTransactionsCsv, toSimpleRow } from './export-csv';
import {
  buildConsolidatedReport,
  restrictToAccount,
  restrictToCategory,
  restrictToCurrency,
  restrictToOwner,
  type ReportTransaction,
} from './consolidated-report';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** Optional views of the monthly report. Each one only narrows the movements; none adds any. */
export interface MonthlyReportFilters {
  accountId?: string;
  categoryId?: string;
  /** Original currency of the reported amount; other currencies are left out, never converted into it. */
  currency?: string;
}

interface ExportOptions {
  mode?: 'ledger' | 'simple';
  accountId?: string;
  categoryId?: string;
  holderPersonId?: string;
  kind?: TransactionKind;
  search?: string;
}

/** Applies the account, category and currency views in turn. Each one only narrows the movements. */
function applyViewFilters(transactions: ReportTransaction[], filters: MonthlyReportFilters): ReportTransaction[] {
  let result = transactions;
  if (filters.accountId) result = restrictToAccount(result, filters.accountId);
  if (filters.categoryId) result = restrictToCategory(result, filters.categoryId);
  if (filters.currency) result = restrictToCurrency(result, filters.currency);
  return result;
}

/** One row per posting: the accounting view of an export (senior review 01b FIN-57 builds only this when asked). */
function toLedgerRows(rows: ExportTransaction[]) {
  return rows.flatMap((t) =>
    t.postings.map((p) => ({
      date: t.date.toISOString().slice(0, 10),
      kind: t.kind,
      status: t.status,
      description: t.description,
      account: p.account?.name ?? '',
      category: p.category?.name ?? '',
      amount: toMoneyString(p.amount.toString()),
      currency: p.currency,
    })),
  );
}

interface ExportTransaction {
  date: Date;
  kind: string;
  status: string;
  description: string;
  postings: Array<{
    amount: { toString(): string };
    currency: string;
    account: { name: string } | null;
    category: { name: string } | null;
  }>;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rates: ExchangeRatesService,
  ) {}

  /** The household's civil date, for the defaults of the requests. */
  today(householdId: string): Promise<Date> {
    return householdToday(this.prisma, householdId);
  }

  private async loadTransactions(householdId: string, from: Date, to: Date, viewer: Viewer): Promise<ReportTransaction[]> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId,
        AND: [noHiddenPostings(hidden)],
        // Transfers come for their fees only; one without a fee has no category line.
        OR: [{ kind: { in: ['EXPENSE', 'INCOME'] } }, { kind: 'TRANSFER', postings: { some: { categoryId: { not: null } } } }],
        status: COUNTED_STATUS,
        date: { gte: from, lte: to },
      },
      select: {
        id: true,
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
            account: { select: { holderPersonId: true } },
            category: { select: { name: true } },
          },
        },
      },
    });
    const movements = rows.map((t) => ({
      id: t.id,
      date: t.date,
      kind: t.kind,
      status: t.status,
      postings: t.postings.map((p) => ({
        accountId: p.accountId,
        accountOwnerId: p.account?.holderPersonId ?? null,
        categoryId: p.categoryId,
        categoryName: p.category?.name ?? null,
        amount: p.amount.toString(),
        currency: p.currency,
        baseAmount: p.baseAmount?.toString() ?? null,
      })),
    }));
    // Linked refunds count in the month of the credit, before any person view or conversion.
    return applyRefundLinks(movements, await loadRefundEffects(this.prisma, householdId, from, to, hidden));
  }

  /** Audit event of a file of household data leaving the system. */
  async recordExport(householdId: string, actorId: string, detail: string): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action: 'report.exported',
        entityType: 'Household',
        entityId: householdId,
        reason: detail,
      },
    });
  }

  /**
   * CSV export of non-cancelled transactions in a period, always scoped to one
   * household. `ledger` (default) writes one row per posting (accounting view);
   * `simple` writes one row per transaction. Filters mirror the transaction list.
   */
  async exportTransactionsCsv(householdId: string, from: Date, to: Date, options: ExportOptions, viewer: Viewer): Promise<string> {
    const rows = await this.loadExportRows(householdId, from, to, options, viewer);
    // Only the requested form is built (senior review 01b FIN-57).
    return options.mode === 'simple' ? buildSimpleTransactionsCsv(rows.map(toSimpleRow)) : buildTransactionsCsv(toLedgerRows(rows));
  }

  /** JSON twin of the CSV export: same filters, same rows, amounts as exact strings. */
  async exportTransactionsJson(householdId: string, from: Date, to: Date, options: ExportOptions, viewer: Viewer) {
    const rows = await this.loadExportRows(householdId, from, to, options, viewer);
    return {
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
      mode: options.mode ?? 'ledger',
      rows: options.mode === 'simple' ? rows.map(toSimpleRow) : toLedgerRows(rows),
    };
  }

  private async loadExportRows(householdId: string, from: Date, to: Date, options: ExportOptions, viewer: Viewer) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const postingFilter =
      options.accountId || options.categoryId || options.holderPersonId
        ? {
            postings: {
              some: {
                ...(options.accountId ? { accountId: options.accountId } : {}),
                ...(options.holderPersonId ? { account: { holderPersonId: options.holderPersonId } } : {}),
                ...(options.categoryId ? { categoryId: options.categoryId } : {}),
              },
            },
          }
        : {};
    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId,
        status: COUNTED_STATUS,
        date: { gte: from, lte: to },
        AND: [noHiddenPostings(hidden)],
        ...(options.kind ? { kind: options.kind } : {}),
        ...(options.search ? { description: { contains: likeLiteral(options.search), mode: 'insensitive' as const } } : {}),
        ...postingFilter,
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      select: {
        date: true,
        kind: true,
        status: true,
        description: true,
        postings: {
          select: {
            amount: true,
            currency: true,
            account: { select: { id: true, name: true, currency: true } },
            category: { select: { name: true } },
          },
        },
      },
    });
    return rows;
  }

  async monthly(householdId: string, month: Date, viewer: Viewer, holderPersonId?: string, filters: MonthlyReportFilters = {}) {
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });
    const all = await this.loadTransactions(householdId, startOfMonth(month), endOfMonth(month), viewer);
    // Views narrow the same movements; the ids come from the household's own rows, so a foreign id matches nothing.
    const transactions = applyViewFilters(holderPersonId ? restrictToOwner(all, holderPersonId) : all, filters);
    // Optional EUR consolidation: only where a valid manual rate exists.
    const rates = await this.rates.forPeriod(householdId, startOfMonth(month), endOfMonth(month));
    const converted = applyReportingRates(transactions, rates, household.baseCurrency);
    return {
      ...buildConsolidatedReport(converted.transactions, household.baseCurrency),
      ratesUsed: converted.usage,
      conversionPolicy: textOrCode('REPORT_CONVERSION_POLICY', { days: RATE_MAX_AGE_DAYS }),
    };
  }

  /** CSV of the yearly consolidated report; same figures and policy as `annual`. */
  async exportAnnualCsv(householdId: string, year: number, viewer: Viewer, filters: MonthlyReportFilters = {}): Promise<string> {
    return buildAnnualCsv(await this.annual(householdId, year, viewer, filters));
  }

  /** Yearly report plus the previous year for comparison (one query over both years). */
  async annual(householdId: string, year: number, viewer: Viewer, filters: MonthlyReportFilters = {}) {
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });
    const from = civilDate(year - 1, 1, 1);
    const to = civilDate(year, 12, 31);
    // The views narrow both years, so the comparison with the previous year uses the same movements.
    const loaded = applyViewFilters(await this.loadTransactions(householdId, from, to, viewer), filters);
    // Same policy as the monthly report: convert only where a valid manual rate exists.
    const rates = await this.rates.forPeriod(householdId, from, to);
    const converted = applyReportingRates(loaded, rates, household.baseCurrency);
    return {
      ...buildAnnualReport(converted.transactions, year, household.baseCurrency),
      ratesUsed: converted.usage,
      conversionPolicy: textOrCode('REPORT_CONVERSION_POLICY', { days: RATE_MAX_AGE_DAYS }),
    };
  }

  /**
   * Balances per account and net worth up to the end of the month (today, for the month under way),
   * plus unpaired transfer candidates.
   */
  async balances(householdId: string, month: Date, viewer: Viewer, holderPersonId?: string) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });
    const today = await householdToday(this.prisma, householdId);
    // The month under way is cut at today, as on the dashboard (FIN-011).
    const underWay = startOfMonth(month).getTime() <= today.getTime() && today.getTime() < endOfMonth(month).getTime();
    const cutoff = underWay ? today : endOfMonth(month);
    const gone = goneBy(await closedAccountEnds(this.prisma, householdId), startOfMonth(month));
    // The database sums the postings per account and currency: the history is never loaded.
    const posted = {
      accountId: { not: null, notIn: gone },
      ...(holderPersonId ? { account: { holderPersonId } } : {}),
      transaction: {
        householdId,
        status: COUNTED_STATUS,
        date: { lte: cutoff },
        AND: [noHiddenPostings(hidden)],
      },
    };
    const sums = await this.prisma.posting.groupBy({
      by: ['accountId', 'currency'],
      where: posted,
      _sum: { amount: true, baseAmount: true },
    });
    // Postings without a stored base amount; zero amounts need no conversion.
    const unbased = await this.prisma.posting.groupBy({
      by: ['accountId', 'currency'],
      where: { ...posted, baseAmount: null, amount: { not: '0' } },
      _sum: { amount: true },
      _count: { _all: true },
    });
    const accountIds = [...new Set([...sums, ...unbased].map((g) => g.accountId!))];
    const accountInfo = new Map(
      (accountIds.length
        ? await this.prisma.financialAccount.findMany({
            where: { id: { in: accountIds }, householdId },
            select: { id: true, name: true, type: true, currency: true },
          })
        : []
      ).map((a) => [a.id, a]),
    );
    const cells = new Map<string, BalanceTotal>();
    const cellFor = (
      accountId: string,
      accountName: string,
      accountCurrency: string,
      isBenefit: boolean,
      currency: string,
    ): BalanceTotal => {
      const key = `${accountId}|${currency}`;
      let cell = cells.get(key);
      if (!cell) {
        cell = {
          accountId,
          accountName,
          accountCurrency,
          isBenefit,
          currency,
          amount: '0',
          storedBase: '0',
          unbasedAmount: '0',
          unbasedCount: 0,
        };
        cells.set(key, cell);
      }
      return cell;
    };
    // Same definition as the account list: opening balance + movements. An account
    // opened after the reported month only counts if it already had movements.
    const accounts = await this.prisma.financialAccount.findMany({
      where: { householdId, ...(holderPersonId ? { holderPersonId } : {}), ...visibleAccountsWhere(viewer), id: { notIn: gone } },
      select: { id: true, name: true, type: true, currency: true, openingBalance: true, openingBalanceDate: true },
    });
    const moved = new Set(sums.map((g) => g.accountId));
    for (const a of accounts.filter((a) => moved.has(a.id) || a.openingBalanceDate <= cutoff)) {
      const cell = cellFor(a.id, a.name, a.currency, a.type === 'MEAL_BENEFIT', a.currency);
      const opening = a.openingBalance.toString();
      cell.amount = toMoneyString(add(cell.amount, opening));
      if (!toDecimal(opening).isZero()) {
        cell.unbasedAmount = toMoneyString(add(cell.unbasedAmount, opening));
        cell.unbasedCount += 1;
      }
    }
    const cellOf = (g: { accountId: string | null; currency: string }) => {
      const info = accountInfo.get(g.accountId!);
      return cellFor(g.accountId!, info?.name ?? '', info?.currency ?? g.currency, info?.type === 'MEAL_BENEFIT', g.currency);
    };
    for (const g of sums) {
      const cell = cellOf(g);
      cell.amount = toMoneyString(add(cell.amount, g._sum.amount?.toString() ?? '0'));
      cell.storedBase = toMoneyString(add(cell.storedBase, g._sum.baseAmount?.toString() ?? '0'));
    }
    for (const g of unbased) {
      const cell = cellOf(g);
      cell.unbasedAmount = toMoneyString(add(cell.unbasedAmount, g._sum.amount?.toString() ?? '0'));
      cell.unbasedCount += g._count._all;
    }
    // Net worth and bank balances exclude benefit cards, which are listed apart.
    const totals = [...cells.values()];
    const summary = buildBalanceSummaryFromTotals(
      totals.filter((t) => !t.isBenefit),
      household.baseCurrency,
    );
    const benefits = buildBalanceSummaryFromTotals(
      totals.filter((t) => t.isBenefit),
      household.baseCurrency,
    );
    // Transfer candidates need the movements of the reported month only.
    const monthRows = await this.prisma.posting.findMany({
      where: {
        ...posted,
        transaction: {
          ...posted.transaction,
          date: { gte: startOfMonth(month), lte: endOfMonth(month) },
          kind: { in: ['EXPENSE', 'INCOME'] },
        },
      },
      select: {
        id: true,
        accountId: true,
        amount: true,
        currency: true,
        account: { select: { type: true } },
        transaction: { select: { date: true } },
      },
    });
    const transferCandidateCount = countTransferCandidates(
      monthRows
        .filter((p) => p.account?.type !== 'MEAL_BENEFIT')
        .map((p) => ({
          id: p.id,
          accountId: p.accountId!,
          date: p.transaction.date,
          amount: p.amount.toString(),
          currency: p.currency,
        })),
    );
    return {
      baseCurrency: household.baseCurrency,
      ...summary,
      benefits: { accounts: benefits.accounts, byCurrency: benefits.byCurrency },
      transferCandidateCount,
    };
  }
}
