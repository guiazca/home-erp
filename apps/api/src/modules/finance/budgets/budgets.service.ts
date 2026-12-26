import { householdToday } from '../../../shared/household-today';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { add, subtract, toDecimal, toMoneyString } from '../../../shared/money';
import { hiddenAccountIds, noHiddenPostings, type Viewer } from '../../../platform/visibility/holder-visibility';
import { Decimal } from 'decimal.js';
import { endOfMonth, formatIso, startOfMonth } from '../../../shared/dates';
import { refundsByCategory } from '../refunds/refund-reads';
import { committedCharges } from '../recurring/commitments';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/**
 * Orçamento por categoria, com a noção de COMPROMETIDO.
 *
 * Nem envelope puro nem zero-based imposto. A coluna que falta aos produtos
 * existentes é a terceira: não basta saber quanto já se gastou, é preciso saber
 * quanto já está prometido e ainda não saiu.
 *
 *   Moradia   planeado 1.200   realizado 0   comprometido 1.150   disponível 50
 *
 * Sem essa coluna, uma categoria com a renda por pagar parece ter o orçamento
 * todo livre no dia 1 do mês. O comprometido é trivial de calcular porque a
 * dimensão Expected existe — parcelas agendadas e cobranças esperadas.
 *
 * Ver secção 18 do estudo financeiro.
 */

/**
 * Orçamentos mensais por categoria de despesa.
 *
 * REGRAS (ver docs/operations/12-orcamentos-mensais.md):
 *  - O limite é por (mês, categoria, moeda). EUR e BRL nunca se somam: cada
 *    moeda tem o seu próprio estado e os seus próprios totais.
 *  - "Gasto" são as linhas de categoria de despesa de transações EXPENSE não
 *    canceladas, na data da transação. Transferências, pagamentos de fatura e
 *    ajustes não têm categoria de despesa, logo não contam (nem em dobro).
 *  - Compra no cartão conta na data da compra (não no pagamento da fatura);
 *    cada parcela conta na sua própria data. Estornos são linhas negativas na
 *    categoria e abatem o gasto.
 *  - Reembolsos ligados (ADR-0019) abatem o gasto da categoria da despesa no mês
 *    do crédito. "Gasto" é sempre líquido; bruto e reembolsado vão ao lado. Um
 *    mês pode ficar com gasto líquido negativo.
 *  - Percentagem e alertas usam só o gasto efetivo: 80% = aviso, 100% = limite.
 *  - O "comprometido" (cobranças esperadas) é informativo e não entra nos alertas.
 *  - A tarifa de uma transferência é gasto da sua categoria; o valor transferido não.
 *  - Nada aqui altera transações: o orçamento só lê.
 */

export type BudgetLevel = 'OK' | 'NEAR' | 'OVER';

export interface BudgetLineStatus {
  categoryId: string;
  categoryName: string;
  planned: string;
  /** Net spend: gross − refunded. This is what counts against the limit. */
  spent: string;
  grossSpent: string;
  /** Reversals and linked refunds that count in this month. */
  refunded: string;
  /** planeado − gasto efetivo (negativo = excedido). */
  available: string;
  /** Cobranças esperadas ainda não ocorridas; informativo. */
  committed: string;
  availableAfterCommitted: string;
  usedPercent: string;
  /** OK < 80% ≤ NEAR < 100% ≤ OVER. */
  status: BudgetLevel;
}

export interface BudgetCurrencyStatus {
  currency: string;
  lines: BudgetLineStatus[];
  totals: {
    planned: string;
    spent: string;
    available: string;
    committed: string;
    usedPercent: string;
    status: BudgetLevel;
    /** Gasto em categorias sem limite neste mês. */
    unbudgetedSpend: string;
    /** Todo o gasto do mês nesta moeda (orçamentado + não orçamentado). */
    totalSpent: string;
    /** Whole month in this currency; totalSpent = totalGross − totalRefunded. */
    totalGross: string;
    totalRefunded: string;
  };
}

const ZERO = new Decimal(0);

/** Percentagem exata (truncada a 1 casa, para nunca mostrar 100.0 antes de 100%). */
function percentOf(spent: Decimal, planned: Decimal): Decimal {
  if (planned.lessThanOrEqualTo(0)) return ZERO;
  return spent.times(100).dividedBy(planned).toDecimalPlaces(1, Decimal.ROUND_DOWN);
}

/** Limiares comparados sem divisões, logo sem arredondamentos. */
export function levelOf(spent: Decimal, planned: Decimal): BudgetLevel {
  if (planned.lessThanOrEqualTo(0)) return 'OK';
  if (spent.times(100).greaterThanOrEqualTo(planned.times(100))) return 'OVER';
  if (spent.times(100).greaterThanOrEqualTo(planned.times(80))) return 'NEAR';
  return 'OK';
}

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The household's civil date, for the defaults of the requests. */
  today(householdId: string): Promise<Date> {
    return householdToday(this.prisma, householdId);
  }

  /** Budget periods, newest first, one page at a time (#173). */
  async listPeriods(householdId: string, opts: { cursor?: string | null; limit?: number } = {}) {
    const size = pageSize(opts.limit);
    if (opts.cursor) {
      // A cursor from another household reveals nothing: it yields an empty page, never a read.
      const owned = await this.prisma.budget.findFirst({ where: { id: opts.cursor, householdId }, select: { id: true } });
      if (!owned) return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.budget.findMany({
      where: { householdId },
      // `id` last makes the order total, so a cursor never skips or repeats rows.
      orderBy: [{ periodStart: 'desc' }, { id: 'desc' }],
      ...cursorTake(size, opts.cursor),
      select: { id: true, name: true, periodStart: true, periodEnd: true },
    });
    const page = toCursorPage(rows, size);
    return {
      items: page.items.map((b) => ({
        id: b.id,
        name: b.name,
        periodStart: formatIso(b.periodStart),
        periodEnd: formatIso(b.periodEnd),
      })),
      nextCursor: page.nextCursor,
    };
  }

  /**
   * Define (cria ou edita) o limite de uma categoria, num mês e numa moeda.
   * Só mexe nessa linha; as restantes e as transações ficam como estão.
   */
  async setLimit(
    householdId: string,
    input: { month: Date; categoryId: string; currency: string; plannedAmount: string },
    actorId?: string,
  ) {
    const planned = toDecimal(input.plannedAmount);
    if (planned.lessThanOrEqualTo(0)) {
      throw new BadRequestException({ messageCode: 'BUDGET_AMOUNT_NOT_POSITIVE' });
    }
    const currency = input.currency.toUpperCase();
    await this.assertExpenseCategory(householdId, input.categoryId);

    const periodStart = startOfMonth(input.month);
    const periodEnd = endOfMonth(input.month);

    return this.prisma.$transaction(async (tx) => {
      const budget = await this.lockBudget(tx, householdId, periodStart, periodEnd, currency);
      const where = { budgetId_categoryId_currency: { budgetId: budget, categoryId: input.categoryId, currency } };
      const previous = await tx.budgetLine.findUnique({ where });
      // A stored historical value with more decimals can be saved back (decision D8).
      assertCurrencyPrecision(input.plannedAmount, currency, 'plannedAmount', previous?.plannedAmount.toString());
      const next = new Prisma.Decimal(planned.toString());

      if (previous && previous.plannedAmount.equals(next)) {
        return { budgetId: budget, categoryId: input.categoryId, currency, plannedAmount: toMoneyString(planned), changed: false };
      }

      if (previous) {
        await tx.budgetLine.update({ where, data: { plannedAmount: next } });
      } else {
        await tx.budgetLine.create({
          data: { id: newId(), budgetId: budget, categoryId: input.categoryId, currency, plannedAmount: next },
        });
      }

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: previous ? 'budget.limit.updated' : 'budget.limit.created',
          entityType: 'Budget',
          entityId: budget,
          changedFields: ['plannedAmount'],
          changes: auditChanges(previous, { plannedAmount: next }, ['plannedAmount']),
          reason: `category=${input.categoryId} currency=${currency} previous=${previous ? toMoneyString(previous.plannedAmount.toString()) : 'none'} new=${toMoneyString(planned)}`,
        },
      });
      return { budgetId: budget, categoryId: input.categoryId, currency, plannedAmount: toMoneyString(planned), changed: true };
    });
  }

  /** Elimina um limite. As transações não são tocadas; a auditoria guarda o valor anterior. */
  async removeLimit(householdId: string, input: { month: Date; categoryId: string; currency: string }, actorId?: string) {
    const currency = input.currency.toUpperCase();
    const periodStart = startOfMonth(input.month);

    return this.prisma.$transaction(async (tx) => {
      const budget = await tx.budget.findUnique({
        where: { householdId_periodStart: { householdId, periodStart } },
        select: { id: true },
      });
      if (!budget) throw new NotFoundException({ messageCode: 'BUDGET_NOT_FOUND' });
      await tx.$queryRaw`SELECT id FROM finance.budgets WHERE id = ${budget.id}::uuid FOR UPDATE`;

      const where = { budgetId_categoryId_currency: { budgetId: budget.id, categoryId: input.categoryId, currency } };
      const previous = await tx.budgetLine.findUnique({ where });
      if (!previous) throw new NotFoundException({ messageCode: 'BUDGET_NOT_FOUND' });

      await tx.budgetLine.delete({ where });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'budget.limit.removed',
          entityType: 'Budget',
          entityId: budget.id,
          changedFields: ['plannedAmount'],
          changes: auditChanges(previous, null, ['plannedAmount']),
          reason: `category=${input.categoryId} currency=${currency} previous=${toMoneyString(previous.plannedAmount.toString())}`,
        },
      });
      return { removed: true };
    });
  }

  /** Cria o orçamento do mês se faltar (atomicamente) e bloqueia-o para serializar edições. */
  private async lockBudget(
    tx: Prisma.TransactionClient,
    householdId: string,
    periodStart: Date,
    periodEnd: Date,
    currency: string,
  ): Promise<string> {
    // INSERT … ON CONFLICT é atómico; o upsert do Prisma faz "ler e inserir" e
    // falha com violação de unicidade quando dois pedidos chegam ao mesmo tempo.
    await tx.$executeRaw`
      INSERT INTO finance.budgets (id, "householdId", name, "periodStart", "periodEnd", currency, "updatedAt")
      VALUES (${newId()}::uuid, ${householdId}::uuid, ${formatIso(periodStart).slice(0, 7)}, ${periodStart}::date, ${periodEnd}::date, ${currency}, now())
      ON CONFLICT ("householdId", "periodStart") DO NOTHING`;
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM finance.budgets WHERE "householdId" = ${householdId}::uuid AND "periodStart" = ${periodStart}::date FOR UPDATE`;
    return rows[0]!.id;
  }

  private async assertExpenseCategory(householdId: string, categoryId: string) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { type: true, isArchived: true },
    });
    if (!category) throw new NotFoundException({ messageCode: 'BUDGET_CATEGORY_NOT_FOUND' });
    if (category.isArchived) throw new BadRequestException({ messageCode: 'CATEGORY_ARCHIVED' });
    if (category.type !== 'EXPENSE') {
      throw new BadRequestException({ messageCode: 'BUDGET_CATEGORY_NOT_EXPENSE' });
    }
  }

  /**
   * Estado do orçamento de um mês, uma entrada por moeda.
   * Mês sem orçamento mas com despesas devolve só o gasto (por moeda).
   */
  async status(householdId: string, month: Date, viewer: Viewer) {
    const periodStart = startOfMonth(month);
    const periodEnd = endOfMonth(month);
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);

    const budget = await this.prisma.budget.findUnique({
      where: { householdId_periodStart: { householdId, periodStart } },
      include: {
        lines: { include: { category: { select: { id: true, name: true, parent: { select: { name: true } } } } } },
      },
    });

    const spentLines: Prisma.PostingWhereInput = {
      categoryId: { not: null },
      category: { type: 'EXPENSE', householdId },
      transaction: {
        householdId,
        AND: [noHiddenPostings(hidden)],
        // A transfer's only category line is its fee, which is spending (D15).
        kind: { in: ['EXPENSE', 'TRANSFER'] },
        status: COUNTED_STATUS,
        date: { gte: periodStart, lte: periodEnd },
      },
    };
    const today = await this.today(householdId);
    const [netRows, reversalRows, linkedRows, commitments] = await Promise.all([
      this.prisma.posting.groupBy({ by: ['categoryId', 'currency'], where: spentLines, _sum: { amount: true } }),
      // Negative category lines: reversals already included in the figures above.
      this.prisma.posting.groupBy({
        by: ['categoryId', 'currency'],
        where: { ...spentLines, amount: { lt: 0 } },
        _sum: { amount: true },
      }),
      refundsByCategory(this.prisma, householdId, periodStart, periodEnd, hidden),
      committedCharges(this.prisma, householdId, { from: periodStart, to: periodEnd, today }, hidden),
    ]);

    const key = (categoryId: string, currency: string) => `${currency}|${categoryId}`;
    const spent = new Map<string, Decimal>();
    const refunded = new Map<string, Decimal>();
    /** Every category with something this month, spent or only refunded. */
    const activity = new Map<string, { categoryId: string; currency: string }>();
    const touch = (categoryId: string, currency: string) => {
      const k = key(categoryId, currency);
      activity.set(k, { categoryId, currency });
      return k;
    };
    for (const r of netRows) {
      spent.set(touch(r.categoryId!, r.currency), toDecimal((r._sum.amount ?? new Prisma.Decimal(0)).toString()));
    }
    for (const r of reversalRows) {
      refunded.set(touch(r.categoryId!, r.currency), toDecimal((r._sum.amount ?? new Prisma.Decimal(0)).toString()).negated());
    }
    for (const r of linkedRows) {
      const k = touch(r.categoryId, r.currency);
      spent.set(k, subtract(spent.get(k) ?? ZERO, r.amount));
      refunded.set(k, add(refunded.get(k) ?? ZERO, r.amount));
    }
    const committed = new Map<string, Decimal>();
    for (const c of commitments) {
      const k = key(c.categoryId, c.currency);
      committed.set(k, add(committed.get(k) ?? ZERO, c.amount));
    }

    const currencies = [
      ...new Set([...(budget?.lines ?? []).map((l) => l.currency), ...[...activity.values()].map((r) => r.currency)]),
    ].sort();

    const byCurrency: BudgetCurrencyStatus[] = currencies.map((currency) => {
      const lines: BudgetLineStatus[] = (budget?.lines ?? [])
        .filter((l) => l.currency === currency)
        .map((l) => {
          const planned = toDecimal(l.plannedAmount.toString());
          const s = spent.get(key(l.categoryId, currency)) ?? ZERO;
          const c = committed.get(key(l.categoryId, currency)) ?? ZERO;
          return {
            categoryId: l.categoryId,
            categoryName: l.category.parent ? `${l.category.parent.name} / ${l.category.name}` : l.category.name,
            planned: toMoneyString(planned),
            spent: toMoneyString(s),
            grossSpent: toMoneyString(add(s, refunded.get(key(l.categoryId, currency)) ?? ZERO)),
            refunded: toMoneyString(refunded.get(key(l.categoryId, currency)) ?? ZERO),
            available: toMoneyString(subtract(planned, s)),
            committed: toMoneyString(c),
            availableAfterCommitted: toMoneyString(subtract(planned, add(s, c))),
            usedPercent: percentOf(s, planned).toFixed(1),
            status: levelOf(s, planned),
          };
        })
        .sort((a, b) => a.categoryName.localeCompare(b.categoryName, 'pt'));

      const budgeted = new Set(lines.map((l) => l.categoryId));
      const plannedTotal = add(...lines.map((l) => l.planned));
      const spentBudgeted = add(...lines.map((l) => l.spent));
      const inCurrency = [...activity.entries()].filter(([, v]) => v.currency === currency);
      const unbudgeted = add(...inCurrency.filter(([, v]) => !budgeted.has(v.categoryId)).map(([k]) => spent.get(k) ?? ZERO));
      const totalRefunded = add(...inCurrency.map(([k]) => refunded.get(k) ?? ZERO));

      return {
        currency,
        lines,
        totals: {
          planned: toMoneyString(plannedTotal),
          spent: toMoneyString(spentBudgeted),
          available: toMoneyString(subtract(plannedTotal, spentBudgeted)),
          committed: toMoneyString(add(...lines.map((l) => l.committed))),
          usedPercent: percentOf(spentBudgeted, plannedTotal).toFixed(1),
          status: levelOf(spentBudgeted, plannedTotal),
          unbudgetedSpend: toMoneyString(unbudgeted),
          totalSpent: toMoneyString(add(spentBudgeted, unbudgeted)),
          totalGross: toMoneyString(add(spentBudgeted, unbudgeted, totalRefunded)),
          totalRefunded: toMoneyString(totalRefunded),
        },
      };
    });

    return {
      exists: Boolean(budget),
      period: { from: formatIso(periodStart), to: formatIso(periodEnd) },
      currencies,
      byCurrency,
    };
  }
}
