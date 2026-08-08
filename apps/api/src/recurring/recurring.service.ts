import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Frequency } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { addDays, addMonths, formatIso, resolveDayInMonth, toCivil } from '../shared/dates';
import { toMoneyString } from '../shared/money';

/**
 * A dimensão Expected.
 *
 * Sem isto não há "diferença" para calcular: o sistema saberia o que aconteceu,
 * mas não o que devia ter acontecido. É também o que permite detetar uma
 * AUSÊNCIA — a conta que costuma chegar e não chegou — que é o sinal mais
 * valioso e o que nenhum concorrente estudado deteta.
 */
@Injectable()
export class RecurringService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string) {
    const rules = await this.prisma.recurringRule.findMany({
      where: { householdId },
      include: {
        category: { select: { name: true } },
        account: { select: { name: true } },
        charges: {
          where: { status: { in: ['EXPECTED', 'MISSING'] } },
          orderBy: { dueDate: 'asc' },
          take: 3,
        },
      },
      orderBy: { name: 'asc' },
    });

    return rules.map((rule) => ({
      id: rule.id,
      name: rule.name,
      expectedAmount: rule.expectedAmount ? toMoneyString(rule.expectedAmount.toString()) : null,
      isVariable: rule.isVariable,
      currency: rule.currency,
      frequency: rule.frequency,
      dayOfMonth: rule.dayOfMonth,
      toleranceDays: rule.toleranceDays,
      variancePercent: rule.variancePercent.toString(),
      isActive: rule.isActive,
      category: rule.category?.name ?? null,
      account: rule.account?.name ?? null,
      nextCharges: rule.charges.map((c) => ({
        id: c.id,
        dueDate: formatIso(c.dueDate),
        expectedAmount: c.expectedAmount ? toMoneyString(c.expectedAmount.toString()) : null,
        status: c.status,
      })),
    }));
  }

  async create(
    householdId: string,
    input: {
      name: string;
      categoryId?: string;
      accountId?: string;
      expectedAmount?: string;
      isVariable?: boolean;
      currency: string;
      frequency: Frequency;
      dayOfMonth?: number;
      startDate: Date;
      toleranceDays?: number;
      variancePercent?: string;
    },
  ) {
    if (input.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: input.categoryId, householdId },
      });
      if (!category) throw new NotFoundException('Categoria não encontrada.');
    }

    const ruleId = newId();
    const rule = await this.prisma.recurringRule.create({
      data: {
        id: ruleId,
        householdId,
        name: input.name,
        categoryId: input.categoryId,
        accountId: input.accountId,
        expectedAmount: input.expectedAmount ? new Prisma.Decimal(input.expectedAmount) : null,
        isVariable: input.isVariable ?? !input.expectedAmount,
        currency: input.currency.toUpperCase(),
        frequency: input.frequency,
        dayOfMonth: input.dayOfMonth ?? toCivil(input.startDate).day,
        startDate: input.startDate,
        toleranceDays: input.toleranceDays ?? 5,
        variancePercent: new Prisma.Decimal(input.variancePercent ?? '10'),
      },
    });

    await this.generateCharges(householdId, ruleId, 6);
    return rule;
  }

  /**
   * Materializa as próximas N ocorrências esperadas.
   *
   * Idempotente por (ruleId, dueDate): correr duas vezes não duplica.
   */
  async generateCharges(householdId: string, ruleId: string, occurrences = 6): Promise<number> {
    const rule = await this.prisma.recurringRule.findFirst({
      where: { id: ruleId, householdId },
    });
    if (!rule) throw new NotFoundException('Recorrência não encontrada.');

    const dates = this.nextDueDates(rule.startDate, rule.frequency, rule.dayOfMonth, occurrences);
    let created = 0;

    for (const dueDate of dates) {
      if (rule.endDate && dueDate > rule.endDate) break;

      const existing = await this.prisma.expectedCharge.findUnique({
        where: { ruleId_dueDate: { ruleId, dueDate } },
        select: { id: true },
      });
      if (existing) continue;

      await this.prisma.expectedCharge.create({
        data: {
          id: newId(),
          ruleId,
          dueDate,
          expectedAmount: rule.expectedAmount,
          currency: rule.currency,
          status: 'EXPECTED',
        },
      });
      created += 1;
    }

    return created;
  }

  /** Datas futuras a partir de hoje, respeitando o dia nominal da recorrência. */
  private nextDueDates(
    startDate: Date,
    frequency: Frequency,
    dayOfMonth: number | null,
    count: number,
  ): Date[] {
    const today = new Date();
    const dates: Date[] = [];

    if (frequency === 'WEEKLY' || frequency === 'BIWEEKLY') {
      const step = frequency === 'WEEKLY' ? 7 : 14;
      let cursor = startDate;
      while (cursor < today) cursor = addDays(cursor, step);
      for (let i = 0; i < count; i++) {
        dates.push(cursor);
        cursor = addDays(cursor, step);
      }
      return dates;
    }

    const monthStep =
      frequency === 'MONTHLY'
        ? 1
        : frequency === 'BIMONTHLY'
          ? 2
          : frequency === 'QUARTERLY'
            ? 3
            : frequency === 'SEMIANNUAL'
              ? 6
              : frequency === 'ANNUAL'
                ? 12
                : 1;

    const nominalDay = dayOfMonth ?? toCivil(startDate).day;
    let cursor = startDate;
    while (cursor < today) cursor = addMonths(cursor, monthStep);

    for (let i = 0; i < count; i++) {
      const civil = toCivil(cursor);
      dates.push(resolveDayInMonth(civil.year, civil.month, nominalDay));
      cursor = addMonths(cursor, monthStep);
    }
    return dates;
  }

  /**
   * Deteta cobranças esperadas que passaram da tolerância sem aparecer.
   *
   * Este é o sinal de AUSÊNCIA. Produz uma divergência com evidência e um item
   * na Financial Inbox.
   */
  async detectMissingCharges(householdId: string, reference?: Date): Promise<number> {
    const now = reference ?? new Date();

    const candidates = await this.prisma.expectedCharge.findMany({
      where: {
        rule: { householdId, isActive: true },
        status: 'EXPECTED',
        dueDate: { lt: now },
      },
      include: { rule: true },
    });

    let flagged = 0;

    for (const charge of candidates) {
      const deadline = addDays(charge.dueDate, charge.rule.toleranceDays);
      if (now <= deadline) continue;

      await this.prisma.$transaction(async (tx) => {
        await tx.expectedCharge.update({
          where: { id: charge.id },
          data: { status: 'MISSING' },
        });

        const discrepancyId = newId();
        await tx.discrepancy.create({
          data: {
            id: discrepancyId,
            householdId,
            type: 'MISSING_CHARGE',
            severity: 'MEDIUM',
            title: `${charge.rule.name} — cobrança esperada não apareceu`,
            explanation:
              `Era esperada uma cobrança de ${charge.rule.name} a ${formatIso(charge.dueDate)}. ` +
              `Passaram ${charge.rule.toleranceDays} dias de tolerância e não foi encontrada ` +
              'nenhuma transação correspondente.',
            evidence: {
              expectedChargeId: charge.id,
              ruleId: charge.ruleId,
              dueDate: formatIso(charge.dueDate),
              toleranceDays: charge.rule.toleranceDays,
              deadline: formatIso(deadline),
            } as Prisma.InputJsonValue,
            expectedAmount: charge.expectedAmount,
            currency: charge.currency,
            detectedByRule: 'missing-expected-charge',
            ruleVersion: 1,
          },
        });

        await tx.reviewItem.create({
          data: {
            id: newId(),
            householdId,
            kind: 'MISSING_CHARGE',
            severity: 'MEDIUM',
            title: `${charge.rule.name} não chegou`,
            description: `Esperada a ${formatIso(charge.dueDate)}.`,
            financialImpact: charge.expectedAmount,
            currency: charge.currency,
            subjectType: 'ExpectedCharge',
            subjectId: charge.id,
            discrepancyId,
          },
        });
      });

      flagged += 1;
    }

    return flagged;
  }

  /**
   * Liga uma transação existente à cobrança esperada correspondente e avalia a
   * variação face ao esperado.
   */
  async matchCharge(
    householdId: string,
    chargeId: string,
    transactionId: string,
  ): Promise<{ matched: boolean; variancePercent: string | null }> {
    const charge = await this.prisma.expectedCharge.findFirst({
      where: { id: chargeId, rule: { householdId } },
      include: { rule: true },
    });
    if (!charge) throw new NotFoundException('Cobrança esperada não encontrada.');

    const transaction = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      include: { postings: { where: { categoryId: { not: null } } } },
    });
    if (!transaction) throw new NotFoundException('Transação não encontrada.');

    const actual = transaction.postings[0]?.amount ?? new Prisma.Decimal(0);

    let variancePercent: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      await tx.expectedCharge.update({
        where: { id: chargeId },
        data: { status: 'MATCHED' },
      });
      await tx.transaction.update({
        where: { id: transactionId },
        data: { expectedChargeId: chargeId },
      });

      // Só há variação a avaliar quando existe valor esperado. Numa conta
      // variável — eletricidade, água — a comparação faz-se contra o histórico,
      // não contra um valor fixo.
      if (charge.expectedAmount && charge.expectedAmount.greaterThan(0)) {
        const delta = actual.minus(charge.expectedAmount);
        const percent = delta.dividedBy(charge.expectedAmount).times(100);
        variancePercent = percent.toFixed(2);

        if (percent.abs().greaterThan(charge.rule.variancePercent)) {
          const discrepancyId = newId();
          const increased = delta.greaterThan(0);

          await tx.discrepancy.create({
            data: {
              id: discrepancyId,
              householdId,
              type: increased ? 'AMOUNT_INCREASE' : 'AMOUNT_DECREASE',
              severity: increased ? 'HIGH' : 'LOW',
              title: `${charge.rule.name} — valor ${increased ? 'acima' : 'abaixo'} do esperado`,
              explanation:
                `Esperado ${toMoneyString(charge.expectedAmount.toString())} ${charge.currency}, ` +
                `cobrado ${toMoneyString(actual.toString())} ${charge.currency}. ` +
                `Diferença de ${toMoneyString(delta.toString())} (${percent.toFixed(1)}%).`,
              evidence: {
                expectedChargeId: chargeId,
                transactionId,
                expected: charge.expectedAmount.toString(),
                actual: actual.toString(),
                thresholdPercent: charge.rule.variancePercent.toString(),
              } as Prisma.InputJsonValue,
              expectedAmount: charge.expectedAmount,
              actualAmount: actual,
              deltaAmount: delta,
              deltaPercent: percent,
              currency: charge.currency,
              detectedByRule: 'expected-vs-actual-variance',
              ruleVersion: 1,
            },
          });

          await tx.reviewItem.create({
            data: {
              id: newId(),
              householdId,
              kind: 'DISCREPANCY',
              severity: increased ? 'HIGH' : 'LOW',
              title: `${charge.rule.name} ${increased ? 'subiu' : 'desceu'} ${percent.abs().toFixed(0)}%`,
              description: `Esperado ${charge.expectedAmount.toFixed(2)}, cobrado ${actual.toFixed(2)}.`,
              financialImpact: delta.abs(),
              currency: charge.currency,
              subjectType: 'Transaction',
              subjectId: transactionId,
              discrepancyId,
            },
          });
        }
      }
    });

    return { matched: true, variancePercent };
  }
}
