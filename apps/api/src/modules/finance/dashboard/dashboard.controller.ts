import { householdToday } from '../../../shared/household-today';
import { cardDebt, statementOutstanding, statementStatus } from '../cards/statement-math';
import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { IsOptional, IsUUID } from 'class-validator';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { CalendarService } from '../calendar/calendar.service';
import { totalsByCurrency } from '../calendar/events';
import { HouseholdId } from '../../../platform/auth/session.guard';
import { Auth } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { hiddenAccountIds, visibleAccountsWhere, visibleCardsWhere, type Viewer } from '../../../platform/visibility/holder-visibility';
import { add, toDecimal, toMoneyString } from '../../../shared/money';
import { addDays, addMonths, endOfMonth, formatIso, startOfMonth } from '../../../shared/dates';
import type { RefundScope } from '../refunds/refund-reads';
import { closedAccountEnds, goneBy } from '../accounts/account-lifetime';
import { ReportsService } from '../reports/reports.service';
import type { ConsolidatedReport } from '../reports/consolidated-report';
import { IsCivilMonthOrDate } from '../../../shared/validation';
import { activeLocale } from '../../../shared/error-catalog';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/**
 * Dashboard.
 *
 * Cada valor aqui responde a uma pergunta concreta. Nada é decorativo.
 * Ver secção 20 do estudo financeiro.
 */
const UPCOMING_DAYS = 30;

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly calendar: CalendarService,
    private readonly reports: ReportsService,
  ) {}

  /**
   * `scope` narrows the flows, the monthly trend and the top categories to one account
   * and/or one category. Balances, cards and upcoming commitments are not narrowed.
   */
  async summary(householdId: string, viewer: Viewer, reference?: Date, scope: RefundScope = {}) {
    const now = reference ?? (await householdToday(this.prisma, householdId));
    const monthStart = startOfMonth(now);
    const monthEnd = endOfMonth(now);

    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true },
    });

    const [balances, monthFlows, upcoming, cards, monthlyTrend, balanceTrend] = await Promise.all([
      this.accounts.listWithBalances(householdId, viewer),
      this.monthFlows(householdId, monthStart, viewer, scope),
      this.upcomingCommitments(householdId, now, viewer, reference ?? new Date()),
      this.cardSummary(householdId, viewer),
      this.monthlyTrend(householdId, household.baseCurrency, monthStart, viewer, scope),
      this.balanceTrend(householdId, monthStart, viewer),
    ]);

    const topCategories = await this.topCategories(householdId, monthFlows.report);

    // Saldos agregados por moeda. NUNCA somados entre moedas sem conversão.
    const byCurrency: Record<string, string> = {};
    // Benefit cards are restricted value: reported apart, never as money.
    const benefitsByCurrency: Record<string, string> = {};
    for (const account of balances) {
      if (account.kind !== 'ASSET') continue;
      const target = account.type === 'MEAL_BENEFIT' ? benefitsByCurrency : byCurrency;
      target[account.currency] = toMoneyString(add(target[account.currency] ?? '0', account.currentBalance));
    }

    return {
      baseCurrency: household.baseCurrency,
      locale: activeLocale(),
      period: { from: formatIso(monthStart), to: formatIso(monthEnd) },
      balancesByCurrency: byCurrency,
      benefitsByCurrency,
      accounts: balances,
      month: monthFlows.view,
      monthlyTrend,
      balanceTrend,
      upcoming,
      cards,
      topCategories,
    };
  }

  /**
   * Saldo das contas de ativo no fim de cada um dos últimos seis meses, por moeda.
   * Mesma regra de `AccountsService.listWithBalances`: abertura mais os movimentos na
   * moeda da própria conta, sem cancelados. O corte é o fim do mês, ou hoje se o mês
   * ainda está em curso; meses que ainda não começaram ficam de fora. Moedas nunca se somam.
   */
  private async balanceTrend(householdId: string, monthStart: Date, viewer: Viewer) {
    const today = await householdToday(this.prisma, householdId);
    const accounts = await this.prisma.financialAccount.findMany({
      where: {
        householdId,
        kind: 'ASSET',
        type: { not: 'MEAL_BENEFIT' },
        ...visibleAccountsWhere(viewer),
      },
      select: { id: true, currency: true, openingBalance: true, openingBalanceDate: true },
    });
    // A closed account still counts in the months in which it existed (FIN-011).
    const ends = await closedAccountEnds(this.prisma, householdId);
    const months = [5, 4, 3, 2, 1, 0]
      .map((back) => startOfMonth(addMonths(monthStart, -back)))
      .filter((from) => from.getTime() <= today.getTime());
    return Promise.all(
      months.map(async (from) => {
        const end = endOfMonth(from);
        const cutoff = end.getTime() > today.getTime() ? today : end;
        const sums = await this.prisma.posting.groupBy({
          by: ['accountId', 'currency'],
          where: {
            accountId: { in: accounts.map((a) => a.id) },
            transaction: { status: COUNTED_STATUS, date: { lte: cutoff } },
          },
          _sum: { amount: true },
        });
        // Same rule as the reports and the account list: opened by the cut-off, or already moved by it.
        const moved = new Set(sums.map((s) => s.accountId));
        const gone = new Set(goneBy(ends, from));
        const open = accounts.filter((a) => !gone.has(a.id) && (a.openingBalanceDate.getTime() <= cutoff.getTime() || moved.has(a.id)));
        const totals: Record<string, string> = {};
        for (const account of open) {
          const movement = sums.find((s) => s.accountId === account.id && s.currency === account.currency);
          const balance = add(account.openingBalance.toString(), movement?._sum.amount?.toString() ?? '0');
          totals[account.currency] = toMoneyString(add(totals[account.currency] ?? '0', balance));
        }
        return {
          month: formatIso(from).slice(0, 7),
          byCurrency: Object.entries(totals)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([currency, balance]) => ({ currency, balance })),
        };
      }),
    );
  }

  /**
   * Receitas e despesas dos últimos seis meses, até ao mês em curso (ordem cronológica), pelas
   * mesmas regras de `monthFlows`: `total` na moeda base, `byCurrency` por moeda original e
   * `unconverted` o que não tem taxa.
   */
  private async monthlyTrend(householdId: string, baseCurrency: string, monthStart: Date, viewer: Viewer, scope: RefundScope) {
    const months = [5, 4, 3, 2, 1, 0].map((back) => startOfMonth(addMonths(monthStart, -back)));
    return Promise.all(
      months.map(async (from) => {
        const { view } = await this.monthFlows(householdId, from, viewer, scope);
        return {
          month: formatIso(from).slice(0, 7),
          total: { currency: baseCurrency, income: view.income, expense: view.expense },
          byCurrency: view.byCurrency.map(({ currency, income, expense }) => ({ currency, income, expense })),
          unconverted: view.unconverted,
        };
      }),
    );
  }

  /**
   * Income and expense of a month, exactly as the monthly report computes them (FIN-010): same
   * movements, same classification. The main figures are the report's totals in the base currency;
   * `byCurrency` keeps each original currency, never added together, and `unconverted` what has no
   * rate and is therefore outside the main figures.
   */
  private async monthFlows(householdId: string, month: Date, viewer: Viewer, scope: RefundScope) {
    const report = await this.reports.monthly(householdId, month, viewer, undefined, scope);
    /** `expense` is net; `grossExpense − refunds` equals it. */
    const present = (t: { income: string; expenses: string; grossExpenses: string; refunds: string; net: string }) => ({
      income: toMoneyString(t.income),
      expense: toMoneyString(t.expenses),
      grossExpense: toMoneyString(t.grossExpenses),
      refunds: toMoneyString(t.refunds),
      net: toMoneyString(t.net),
    });
    return {
      view: {
        ...present(report),
        byCurrency: [...report.byCurrency]
          .sort((a, b) => a.currency.localeCompare(b.currency))
          .map((c) => ({ currency: c.currency, ...present(c) })),
        unconverted: report.unconverted.map((u) => ({
          currency: u.currency,
          income: toMoneyString(u.income),
          expense: toMoneyString(u.expenses),
        })),
      },
      report,
    };
  }

  /**
   * Money to pay in the next 30 days, from the calendar (D14): one source for
   * both screens, so a settled bill, a discarded charge or an installment inside
   * a statement is treated the same way in each.
   */
  private async upcomingCommitments(householdId: string, now: Date, viewer: Viewer, instant: Date) {
    // `now` is the civil day (midnight UTC) for the range; `instant` is the real moment, which the calendar converts to the household's zone.
    const calendar = await this.calendar.events(householdId, { from: now, to: addDays(now, UPCOMING_DAYS) }, instant, viewer);
    const due = calendar.events.filter((e) => e.direction === 'OUT' && !['PAID', 'CANCELLED', 'INFO'].includes(e.status));
    const totals = totalsByCurrency(due);

    return {
      items: due.map((e) => ({
        kind: e.source,
        label: e.title,
        dueDate: e.date,
        /** What is still to pay; null when no figure is known. */
        amount: e.outstanding,
        currency: e.currency,
        /** Shown, but already inside a card statement: not added again. */
        includedInStatement: !e.countsInTotal && !e.paidWithBenefit,
      })),
      totalByCurrency: Object.fromEntries(totals.filter((t) => toDecimal(t.toPay).greaterThan(0)).map((t) => [t.currency, t.toPay])),
      withoutAmount: due.filter((e) => e.countsInTotal && e.outstanding === null).length,
    };
  }

  private async cardSummary(householdId: string, viewer: Viewer) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    // The real day, whatever month the summary is about.
    const today = await householdToday(this.prisma, householdId);
    const cards = await this.prisma.card.findMany({
      where: { householdId, status: 'ACTIVE', ...visibleCardsWhere(hidden) },
      include: {
        statements: {
          where: { status: { in: ['OPEN', 'CLOSED', 'PARTIALLY_PAID'] } },
          orderBy: { closingDate: 'asc' },
        },
      },
    });

    return cards.map((card) => {
      // The oldest one still asking for money; otherwise the oldest not settled.
      const statement = card.statements.find((s) => statementOutstanding(s).greaterThan(0)) ?? card.statements[0];
      // Every statement still owed, not only the one shown: overdue ones must add up.
      const debt = cardDebt(card.statements, today);
      return {
        id: card.id,
        name: card.name,
        currency: card.currency,
        creditLimit: card.creditLimit ? toMoneyString(card.creditLimit.toString()) : null,
        owed: toMoneyString(debt.owed.toString()),
        overdue: toMoneyString(debt.overdue.toString()),
        overdueCount: debt.overdueCount,
        currentStatement: statement
          ? {
              id: statement.id,
              closingDate: formatIso(statement.closingDate),
              dueDate: formatIso(statement.dueDate),
              total: toMoneyString(statement.totalAmount.toString()),
              outstanding: toMoneyString(statementOutstanding(statement).toString()),
              creditApplied: toMoneyString(statement.creditApplied.toString()),
              status: statementStatus(statement, today),
            }
          : null,
      };
    });
  }

  /** Where the money went, from the month's report: per currency (BRL and EUR are never added), net of refunds. */
  private async topCategories(householdId: string, report: ConsolidatedReport) {
    // A category refunded down to zero or below is not where the money went.
    const largest = report.byCurrency
      .flatMap((c) => c.expensesByCategory.map((r) => ({ categoryId: r.categoryId, currency: c.currency, amount: r.total })))
      .filter((r) => toDecimal(r.amount).greaterThan(0))
      .sort((a, b) => toDecimal(b.amount).comparedTo(toDecimal(a.amount)))
      .slice(0, 8);

    if (largest.length === 0) return [];

    const categories = await this.prisma.category.findMany({
      where: { id: { in: largest.map((r) => r.categoryId) }, householdId },
      select: { id: true, name: true, parent: { select: { name: true } } },
    });
    const byId = new Map(categories.map((c) => [c.id, c]));

    return largest.map((r) => {
      const category = byId.get(r.categoryId);
      return {
        categoryId: r.categoryId,
        name: category?.parent ? `${category.parent.name} / ${category.name}` : (category?.name ?? '—'),
        currency: r.currency,
        amount: r.amount,
      };
    });
  }
}

export class SummaryQuery {
  @IsOptional() @IsCivilMonthOrDate() month?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
}

@Controller('finance/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  summary(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: SummaryQuery) {
    return this.dashboard.summary(householdId, auth, query.month ? new Date(query.month) : undefined, {
      accountId: query.accountId,
      categoryId: query.categoryId,
    });
  }
}
