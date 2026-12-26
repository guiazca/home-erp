import { householdToday } from '../../../shared/household-today';
import { cardDebt, statementOutstanding, statementStatus } from '../cards/statement-math';
import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { IsOptional, IsUUID } from 'class-validator';
import type { CategoryType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { CalendarService } from '../calendar/calendar.service';
import { totalsByCurrency } from '../calendar/events';
import { HouseholdId } from '../../../platform/auth/session.guard';
import { Auth } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import {
  hiddenAccountIds,
  noHiddenPostings,
  visibleAccountsWhere,
  visibleCardsWhere,
  type Viewer,
} from '../../../platform/visibility/holder-visibility';
import { add, subtract, toDecimal, toMoneyString } from '../../../shared/money';
import { addDays, addMonths, endOfMonth, formatIso, startOfMonth } from '../../../shared/dates';
import { refundsByCategory, totalPerCurrency, type RefundScope } from '../refunds/refund-reads';
import { restrictToAccount } from '../reports/consolidated-report';
import { closedAccountEnds, goneBy } from '../accounts/account-lifetime';
import { IsCivilMonthOrDate } from '../../../shared/validation';
import { activeLocale } from '../../../shared/error-catalog';

/**
 * Dashboard.
 *
 * Cada valor aqui responde a uma pergunta concreta. Nada é decorativo.
 * Ver secção 20 do estudo financeiro.
 */
const UPCOMING_DAYS = 30;

/** One income or expense line, already reduced to the share of the filtered account. */
interface CategoryLine {
  categoryId: string;
  type: CategoryType | null;
  amount: string;
  currency: string;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly calendar: CalendarService,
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

    const [balances, monthFlows, upcoming, cards, topCategories, monthlyTrend, balanceTrend] = await Promise.all([
      this.accounts.listWithBalances(householdId, viewer),
      this.monthFlows(householdId, household.baseCurrency, monthStart, monthEnd, viewer, scope),
      this.upcomingCommitments(householdId, now, viewer, reference ?? new Date()),
      this.cardSummary(householdId, viewer),
      this.topCategories(householdId, monthStart, monthEnd, viewer, scope),
      this.monthlyTrend(householdId, household.baseCurrency, monthStart, viewer, scope),
      this.balanceTrend(householdId, monthStart, viewer),
    ]);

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
      month: monthFlows,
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
            transaction: { status: { not: 'CANCELLED' }, date: { lte: cutoff } },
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
   * Receitas e despesas dos últimos seis meses, até ao mês em curso (ordem cronológica).
   * Usa as mesmas regras de `monthFlows`: visibilidade, reembolsos e transferências.
   * Cada moeda fica separada; nada é somado entre moedas.
   */
  private async monthlyTrend(householdId: string, baseCurrency: string, monthStart: Date, viewer: Viewer, scope: RefundScope) {
    const months = [5, 4, 3, 2, 1, 0].map((back) => startOfMonth(addMonths(monthStart, -back)));
    return Promise.all(
      months.map(async (from) => {
        const flows = await this.monthFlows(householdId, baseCurrency, from, endOfMonth(from), viewer, scope);
        return {
          month: formatIso(from).slice(0, 7),
          byCurrency: flows.byCurrency.map(({ currency, income, expense }) => ({ currency, income, expense })),
        };
      }),
    );
  }

  /**
   * The category lines of a period. Under an account filter, a purchase paid from two accounts
   * counts only the share of that account, and a transfer fee only on the account that paid it:
   * the same rule as the reports (owner's decision of 25/12/2026, senior review FIN-21).
   */
  private async categoryLines(
    householdId: string,
    from: Date,
    to: Date,
    hidden: readonly string[],
    scope: RefundScope,
  ): Promise<CategoryLine[]> {
    const ofCategory = { categoryId: scope.categoryId ?? { not: null } };
    const counted: Prisma.TransactionWhereInput = {
      householdId,
      status: { not: 'CANCELLED' },
      // A benefit top-up is neither free income nor expense.
      kind: { not: 'BENEFIT_LOAD' },
      date: { gte: from, lte: to },
      AND: [noHiddenPostings(hidden)],
    };
    if (!scope.accountId) {
      const rows = await this.prisma.posting.findMany({
        where: { ...ofCategory, transaction: counted },
        select: { categoryId: true, amount: true, currency: true, category: { select: { type: true } } },
      });
      return rows.map((r) => ({
        categoryId: r.categoryId!,
        type: r.category?.type ?? null,
        amount: r.amount.toString(),
        currency: r.currency,
      }));
    }

    const transactions = await this.prisma.transaction.findMany({
      where: {
        ...counted,
        AND: [noHiddenPostings(hidden), { postings: { some: { accountId: scope.accountId } } }, { postings: { some: ofCategory } }],
      },
      select: {
        kind: true,
        status: true,
        postings: { select: { accountId: true, categoryId: true, amount: true, currency: true, category: { select: { type: true } } } },
      },
    });
    const types = new Map(transactions.flatMap((t) => t.postings.map((p) => [p.categoryId, p.category?.type ?? null] as const)));
    const shares = restrictToAccount(
      transactions.map((t) => ({
        kind: t.kind,
        status: t.status,
        postings: t.postings.map((p) => ({
          accountId: p.accountId,
          accountOwnerId: null,
          categoryId: p.categoryId,
          categoryName: null,
          amount: p.amount.toString(),
          currency: p.currency,
          baseAmount: null,
        })),
      })),
      scope.accountId,
    );
    return shares.flatMap((t) =>
      t.postings.flatMap((p) =>
        p.categoryId !== null && (!scope.categoryId || p.categoryId === scope.categoryId)
          ? [{ categoryId: p.categoryId, type: types.get(p.categoryId) ?? null, amount: p.amount, currency: p.currency }]
          : [],
      ),
    );
  }

  /**
   * Receitas e despesas do mês, a partir das linhas de categoria.
   *
   * Um total por moeda original: moedas diferentes NUNCA se somam. `income`,
   * `expense` e `net` referem-se apenas aos movimentos na moeda base — não são
   * uma consolidação. A conversão, com taxas explícitas, vive nos relatórios.
   */
  private async monthFlows(householdId: string, baseCurrency: string, from: Date, to: Date, viewer: Viewer, scope: RefundScope = {}) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const rows = await this.categoryLines(householdId, from, to, hidden, scope);

    const totals = new Map<string, { income: string; expense: string; refunds: string }>();
    for (const row of rows) {
      const total = totals.get(row.currency) ?? { income: '0', expense: '0', refunds: '0' };
      if (row.type === 'INCOME') {
        // Linhas de receita são negativas na categoria.
        total.income = toMoneyString(subtract(total.income, row.amount));
      } else if (row.type === 'EXPENSE') {
        total.expense = toMoneyString(add(total.expense, row.amount));
        if (toDecimal(row.amount).isNegative()) total.refunds = toMoneyString(subtract(total.refunds, row.amount));
      }
      totals.set(row.currency, total);
    }

    // The linked part of a credit is not income: it reduces the expense (ADR-0019).
    // Under an account filter, only a credit inside that account was in the income rows above.
    const linked = await refundsByCategory(this.prisma, householdId, from, to, hidden, scope);
    const linkedIncome = new Map(totalPerCurrency(linked.filter((r) => r.creditCounted)));
    for (const [currency, amount] of totalPerCurrency(linked)) {
      const total = totals.get(currency) ?? { income: '0', expense: '0', refunds: '0' };
      total.income = toMoneyString(subtract(total.income, linkedIncome.get(currency) ?? '0'));
      total.expense = toMoneyString(subtract(total.expense, amount));
      total.refunds = toMoneyString(add(total.refunds, amount));
      totals.set(currency, total);
    }

    /** `expense` is net; `grossExpense − refunds` equals it. */
    const present = (income: string, expense: string, refunds: string) => ({
      income: toMoneyString(income),
      expense: toMoneyString(expense),
      grossExpense: toMoneyString(add(expense, refunds)),
      refunds: toMoneyString(refunds),
      net: toMoneyString(subtract(income, expense)),
    });
    const base = totals.get(baseCurrency);

    return {
      ...present(base?.income ?? '0', base?.expense ?? '0', base?.refunds ?? '0'),
      byCurrency: [...totals.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, t]) => ({ currency, ...present(t.income, t.expense, t.refunds) })),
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

  private async topCategories(householdId: string, from: Date, to: Date, viewer: Viewer, scope: RefundScope = {}) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    // Per currency: BRL and EUR are never added together.
    // Net of linked refunds first, and only then the eight largest.
    const net = new Map<string, { categoryId: string; currency: string; amount: string }>();
    for (const r of await this.categoryLines(householdId, from, to, hidden, scope)) {
      if (r.type !== 'EXPENSE') continue;
      const k = `${r.currency}|${r.categoryId}`;
      net.set(k, { categoryId: r.categoryId, currency: r.currency, amount: toMoneyString(add(net.get(k)?.amount ?? '0', r.amount)) });
    }
    for (const r of await refundsByCategory(this.prisma, householdId, from, to, hidden, scope)) {
      const k = `${r.currency}|${r.categoryId}`;
      net.set(k, { categoryId: r.categoryId, currency: r.currency, amount: toMoneyString(subtract(net.get(k)?.amount ?? '0', r.amount)) });
    }
    // A category refunded down to zero or below is not where the money went.
    const largest = [...net.values()]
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
