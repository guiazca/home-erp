import { householdToday } from '../shared/household-today';
import { statementOutstanding } from '../cards/statement-math';
import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { IsISO8601, IsOptional } from 'class-validator';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { HouseholdId } from '../auth/session.guard';
import { add, subtract, toDecimal, toMoneyString } from '../shared/money';
import { endOfMonth, formatIso, startOfMonth } from '../shared/dates';
import { refundsByCategory, totalPerCurrency } from '../refunds/refund-reads';

/**
 * Dashboard.
 *
 * Cada valor aqui responde a uma pergunta concreta. Nada é decorativo.
 * Ver secção 20 do estudo financeiro.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async summary(householdId: string, reference?: Date) {
    const now = reference ?? (await householdToday(this.prisma, householdId));
    const monthStart = startOfMonth(now);
    const monthEnd = endOfMonth(now);

    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { baseCurrency: true, locale: true },
    });

    const [balances, monthFlows, upcoming, cards, topCategories] = await Promise.all([
      this.accounts.listWithBalances(householdId),
      this.monthFlows(householdId, household.baseCurrency, monthStart, monthEnd),
      this.upcomingCommitments(householdId, now),
      this.cardSummary(householdId),
      this.topCategories(householdId, monthStart, monthEnd),
    ]);

    // Saldos agregados por moeda. NUNCA somados entre moedas sem conversão.
    const byCurrency: Record<string, string> = {};
    // Benefit cards are restricted value: reported apart, never as money.
    const benefitsByCurrency: Record<string, string> = {};
    for (const account of balances) {
      if (account.kind !== 'ASSET') continue;
      const target = account.type === 'MEAL_BENEFIT' ? benefitsByCurrency : byCurrency;
      target[account.currency] = toMoneyString(add(target[account.currency] ?? '0', account.balance));
    }

    return {
      baseCurrency: household.baseCurrency,
      locale: household.locale,
      period: { from: formatIso(monthStart), to: formatIso(monthEnd) },
      balancesByCurrency: byCurrency,
      benefitsByCurrency,
      accounts: balances,
      month: monthFlows,
      upcoming,
      cards,
      topCategories,
    };
  }

  /**
   * Receitas e despesas do mês, a partir das linhas de categoria.
   *
   * Um total por moeda original: moedas diferentes NUNCA se somam. `income`,
   * `expense` e `net` referem-se apenas aos movimentos na moeda base — não são
   * uma consolidação. A conversão, com taxas explícitas, vive nos relatórios.
   */
  private async monthFlows(householdId: string, baseCurrency: string, from: Date, to: Date) {
    const rows = await this.prisma.posting.findMany({
      where: {
        categoryId: { not: null },
        transaction: {
          householdId,
          status: { not: 'CANCELLED' },
          // A benefit top-up is neither free income nor expense.
          kind: { not: 'BENEFIT_LOAD' },
          date: { gte: from, lte: to },
        },
      },
      select: { amount: true, currency: true, category: { select: { type: true } } },
    });

    const totals = new Map<string, { income: string; expense: string; refunds: string }>();
    for (const row of rows) {
      const total = totals.get(row.currency) ?? { income: '0', expense: '0', refunds: '0' };
      if (row.category?.type === 'INCOME') {
        // Linhas de receita são negativas na categoria.
        total.income = toMoneyString(add(total.income, row.amount.negated().toString()));
      } else if (row.category?.type === 'EXPENSE') {
        total.expense = toMoneyString(add(total.expense, row.amount.toString()));
        if (row.amount.isNegative()) total.refunds = toMoneyString(add(total.refunds, row.amount.negated().toString()));
      }
      totals.set(row.currency, total);
    }

    // The linked part of a credit is not income: it reduces the expense (ADR-0019).
    for (const [currency, linked] of totalPerCurrency(await refundsByCategory(this.prisma, householdId, from, to))) {
      const total = totals.get(currency) ?? { income: '0', expense: '0', refunds: '0' };
      total.income = toMoneyString(subtract(total.income, linked));
      total.expense = toMoneyString(subtract(total.expense, linked));
      total.refunds = toMoneyString(add(total.refunds, linked));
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
   * Compromissos dos próximos 30 dias.
   *
   * Junta parcelas agendadas e cobranças esperadas de recorrências — a dimensão
   * Expected. É isto que permite dizer "já está comprometido".
   */
  private async upcomingCommitments(householdId: string, now: Date) {
    const horizon = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [installments, expected, statements] = await Promise.all([
      this.prisma.installment.findMany({
        where: {
          plan: { householdId, isCancelled: false },
          status: { in: ['SCHEDULED', 'BILLED'] },
          dueDate: { gte: now, lte: horizon },
        },
        include: {
          plan: { select: { description: true, installmentCount: true, currency: true } },
          // Paid statements are not in the query below, so each installment brings its own.
          cardStatement: { select: { totalAmount: true, paidAmount: true, creditApplied: true } },
        },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.expectedCharge.findMany({
        where: {
          rule: { householdId, isActive: true },
          status: 'EXPECTED',
          dueDate: { gte: now, lte: horizon },
        },
        include: { rule: { select: { name: true, currency: true } } },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.cardStatement.findMany({
        where: {
          card: { householdId },
          status: { in: ['OPEN', 'CLOSED', 'PARTIALLY_PAID'] },
          dueDate: { gte: now, lte: horizon },
        },
        include: { card: { select: { name: true } } },
        orderBy: { dueDate: 'asc' },
      }),
    ]);

    // A parcela de um cartão já está dentro do total da sua fatura: continua
    // visível, mas só a fatura conta para o total. Se a fatura já está paga, a
    // parcela deixou de ser um compromisso.
    const owing = statements.filter((s) => statementOutstanding(s).greaterThan(0));
    const owed = new Set(owing.map((s) => s.id));
    const isSettled = (s: (typeof installments)[number]['cardStatement']) =>
      s !== null && s !== undefined && statementOutstanding(s).isZero();

    const items = [
      ...installments
        .filter((i) => !isSettled(i.cardStatement))
        .map((i) => ({
          kind: 'INSTALLMENT' as const,
          label: `${i.plan.description} (${i.sequence}/${i.plan.installmentCount})`,
          dueDate: formatIso(i.dueDate),
          amount: toMoneyString(i.amount.toString()),
          currency: i.currency,
          includedInStatement: Boolean(i.cardStatementId && owed.has(i.cardStatementId)),
        })),
      ...expected.map((e) => ({
        kind: 'RECURRING' as const,
        label: e.rule.name,
        dueDate: formatIso(e.dueDate),
        amount: e.expectedAmount ? toMoneyString(e.expectedAmount.toString()) : null,
        currency: e.currency,
      })),
      ...owing.map((s) => ({
          kind: 'CARD_STATEMENT' as const,
          label: `Fatura — ${s.card.name}`,
          dueDate: formatIso(s.dueDate),
          amount: toMoneyString(statementOutstanding(s).toString()),
          currency: s.currency,
        })),
    ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const totalByCurrency: Record<string, string> = {};
    for (const item of items) {
      if (!item.amount || ('includedInStatement' in item && item.includedInStatement)) continue;
      totalByCurrency[item.currency] = toMoneyString(
        add(totalByCurrency[item.currency] ?? '0', item.amount),
      );
    }

    return { items, totalByCurrency };
  }

  private async cardSummary(householdId: string) {
    const cards = await this.prisma.card.findMany({
      where: { householdId, status: 'ACTIVE' },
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
      return {
        id: card.id,
        name: card.name,
        currency: card.currency,
        creditLimit: card.creditLimit ? toMoneyString(card.creditLimit.toString()) : null,
        currentStatement: statement
          ? {
              id: statement.id,
              closingDate: formatIso(statement.closingDate),
              dueDate: formatIso(statement.dueDate),
              total: toMoneyString(statement.totalAmount.toString()),
              outstanding: toMoneyString(statementOutstanding(statement).toString()),
              creditApplied: toMoneyString(statement.creditApplied.toString()),
              status: statement.status,
            }
          : null,
      };
    });
  }

  private async topCategories(householdId: string, from: Date, to: Date) {
    // Per currency: BRL and EUR are never added together.
    const rows = await this.prisma.posting.groupBy({
      by: ['categoryId', 'currency'],
      where: {
        categoryId: { not: null },
        category: { type: 'EXPENSE' },
        transaction: { householdId, status: { not: 'CANCELLED' }, date: { gte: from, lte: to } },
      },
      _sum: { amount: true },
    });

    // Net of linked refunds first, and only then the eight largest.
    const net = new Map<string, { categoryId: string; currency: string; amount: string }>(
      rows.map((r) => [
        `${r.currency}|${r.categoryId}`,
        { categoryId: r.categoryId!, currency: r.currency, amount: toMoneyString((r._sum.amount ?? new Prisma.Decimal(0)).toString()) },
      ]),
    );
    for (const r of await refundsByCategory(this.prisma, householdId, from, to)) {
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
  @IsOptional() @IsISO8601() month?: string;
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  summary(@HouseholdId() householdId: string, @Query() query: SummaryQuery) {
    return this.dashboard.summary(householdId, query.month ? new Date(query.month) : undefined);
  }
}
