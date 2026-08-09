import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { add, subtract, toDecimal, toMoneyString } from '../shared/money';
import { endOfMonth, formatIso, startOfMonth } from '../shared/dates';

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

export interface BudgetLineStatus {
  categoryId: string;
  categoryName: string;
  planned: string;
  spent: string;
  committed: string;
  available: string;
  /** Percentagem de (realizado + comprometido) sobre o planeado. */
  usedPercent: string;
  status: 'OK' | 'TIGHT' | 'OVER';
}

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  async listPeriods(householdId: string) {
    const budgets = await this.prisma.budget.findMany({
      where: { householdId },
      orderBy: { periodStart: 'desc' },
      take: 24,
      select: { id: true, name: true, periodStart: true, periodEnd: true, currency: true },
    });
    return budgets.map((b) => ({
      id: b.id,
      name: b.name,
      periodStart: formatIso(b.periodStart),
      periodEnd: formatIso(b.periodEnd),
      currency: b.currency,
    }));
  }

  /** Cria ou atualiza o orçamento de um mês, com as suas linhas. */
  async upsert(
    householdId: string,
    input: {
      month: Date;
      currency: string;
      lines: Array<{ categoryId: string; plannedAmount: string }>;
    },
  ) {
    const periodStart = startOfMonth(input.month);
    const periodEnd = endOfMonth(input.month);

    const categoryIds = input.lines.map((l) => l.categoryId);
    if (categoryIds.length > 0) {
      const count = await this.prisma.category.count({
        where: { id: { in: categoryIds }, householdId },
      });
      if (count !== new Set(categoryIds).size) {
        throw new NotFoundException('Categoria não encontrada.');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.budget.findUnique({
        where: { householdId_periodStart: { householdId, periodStart } },
        select: { id: true },
      });

      const budgetId = existing?.id ?? newId();

      if (!existing) {
        await tx.budget.create({
          data: {
            id: budgetId,
            householdId,
            name: formatIso(periodStart).slice(0, 7),
            periodStart,
            periodEnd,
            currency: input.currency.toUpperCase(),
          },
        });
      }

      // Substitui as linhas: o orçamento de um mês é declarado por inteiro.
      await tx.budgetLine.deleteMany({ where: { budgetId } });

      for (const line of input.lines) {
        if (toDecimal(line.plannedAmount).lessThanOrEqualTo(0)) continue;
        await tx.budgetLine.create({
          data: {
            id: newId(),
            budgetId,
            categoryId: line.categoryId,
            plannedAmount: new Prisma.Decimal(line.plannedAmount),
            currency: input.currency.toUpperCase(),
          },
        });
      }

      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: existing ? 'budget.updated' : 'budget.created',
          entityType: 'Budget',
          entityId: budgetId,
        },
      });

      return { id: budgetId, periodStart: formatIso(periodStart) };
    });
  }

  /**
   * Estado do orçamento de um mês.
   *
   * Realizado vem das linhas de categoria já lançadas. Comprometido vem da
   * dimensão Expected: parcelas agendadas e cobranças esperadas ainda por
   * ocorrer dentro do período.
   */
  async status(householdId: string, month: Date) {
    const periodStart = startOfMonth(month);
    const periodEnd = endOfMonth(month);

    const budget = await this.prisma.budget.findUnique({
      where: { householdId_periodStart: { householdId, periodStart } },
      include: {
        lines: {
          include: { category: { select: { id: true, name: true, parent: { select: { name: true } } } } },
        },
      },
    });

    const [spentRows, expectedRows, installmentRows] = await Promise.all([
      this.prisma.posting.groupBy({
        by: ['categoryId'],
        where: {
          categoryId: { not: null },
          category: { type: 'EXPENSE' },
          transaction: {
            householdId,
            status: { not: 'CANCELLED' },
            date: { gte: periodStart, lte: periodEnd },
          },
        },
        _sum: { amount: true },
      }),
      // Comprometido: cobranças esperadas ainda não encontradas.
      this.prisma.expectedCharge.findMany({
        where: {
          rule: { householdId, isActive: true },
          status: 'EXPECTED',
          dueDate: { gte: periodStart, lte: periodEnd },
        },
        include: { rule: { select: { categoryId: true, expectedAmount: true } } },
      }),
      // Comprometido: parcelas agendadas com vencimento no período.
      this.prisma.installment.findMany({
        where: {
          plan: { householdId, isCancelled: false },
          status: { in: ['SCHEDULED', 'BILLED'] },
          dueDate: { gte: periodStart, lte: periodEnd },
          transaction: null,
        },
        include: {
          plan: { select: { id: true } },
        },
      }),
    ]);

    const spentByCategory = new Map(
      spentRows.map((r) => [r.categoryId!, (r._sum.amount ?? new Prisma.Decimal(0)).toString()]),
    );

    const committedByCategory = new Map<string, string>();
    for (const charge of expectedRows) {
      const categoryId = charge.rule.categoryId;
      if (!categoryId) continue;
      const amount = charge.expectedAmount ?? charge.rule.expectedAmount;
      if (!amount) continue;
      committedByCategory.set(
        categoryId,
        toMoneyString(add(committedByCategory.get(categoryId) ?? '0', amount.toString())),
      );
    }
    // As parcelas sem transação ainda não têm categoria própria; ficam num
    // total à parte em vez de serem imputadas a uma categoria errada.
    const committedInstallments = add(
      ...installmentRows.map((i) => i.amount.toString()),
    );

    const currency = budget?.currency ?? 'EUR';

    const lines: BudgetLineStatus[] = (budget?.lines ?? []).map((line) => {
      const planned = line.plannedAmount.toString();
      const spent = spentByCategory.get(line.categoryId) ?? '0';
      const committed = committedByCategory.get(line.categoryId) ?? '0';
      const used = add(spent, committed);
      const available = subtract(planned, used.toString());
      const percent = toDecimal(planned).greaterThan(0)
        ? used.dividedBy(toDecimal(planned)).times(100)
        : toDecimal('0');

      return {
        categoryId: line.categoryId,
        categoryName: line.category.parent
          ? `${line.category.parent.name} / ${line.category.name}`
          : line.category.name,
        planned: toMoneyString(planned),
        spent: toMoneyString(spent),
        committed: toMoneyString(committed),
        available: toMoneyString(available),
        usedPercent: percent.toFixed(1),
        status: percent.greaterThan(100) ? 'OVER' : percent.greaterThan(85) ? 'TIGHT' : 'OK',
      };
    });

    // Gastos em categorias fora do orçamento — o que o orçamento não previu.
    const budgetedIds = new Set(lines.map((l) => l.categoryId));
    const unbudgeted = add(
      ...spentRows
        .filter((r) => r.categoryId && !budgetedIds.has(r.categoryId))
        .map((r) => (r._sum.amount ?? new Prisma.Decimal(0)).toString()),
    );

    const totals = {
      planned: toMoneyString(add(...lines.map((l) => l.planned))),
      spent: toMoneyString(add(...lines.map((l) => l.spent))),
      committed: toMoneyString(add(...lines.map((l) => l.committed))),
      available: toMoneyString(add(...lines.map((l) => l.available))),
      unbudgetedSpend: toMoneyString(unbudgeted),
      committedInstallments: toMoneyString(committedInstallments),
    };

    return {
      exists: Boolean(budget),
      budgetId: budget?.id ?? null,
      period: { from: formatIso(periodStart), to: formatIso(periodEnd) },
      currency,
      lines,
      totals,
    };
  }
}
