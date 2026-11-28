import { householdToday } from '../shared/household-today';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Frequency } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { assertPerson } from '../people/assert-person';
import { likeLiteral } from '../shared/like';
import { addDays, formatIso, toCivil } from '../shared/dates';
import { nextDueDates } from './due-dates';
import { closeMissingAlert } from './charge-alerts';
import { toMoneyString } from '../shared/money';

/** Whether two due dates are the same billing period of a rule. */
function samePeriod(frequency: Frequency, a: Date, b: Date): boolean {
  if (frequency === 'WEEKLY' || frequency === 'BIWEEKLY') {
    return Math.abs(a.getTime() - b.getTime()) < (frequency === 'WEEKLY' ? 4 : 7) * 86_400_000;
  }
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();
}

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
        charges: { orderBy: { dueDate: 'asc' }, where: { status: { in: ['EXPECTED', 'MISSING'] } }, take: 3 },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    const discarded = await this.prisma.expectedCharge.findMany({
      where: { rule: { householdId }, status: 'DISMISSED' },
      orderBy: { dueDate: 'desc' },
      take: 100,
    });

    return rules.map((rule) => ({
      dismissedCharges: discarded
        .filter((c) => c.ruleId === rule.id)
        .map((c) => ({ id: c.id, dueDate: formatIso(c.dueDate), reason: c.dismissReason })),
      id: rule.id,
      name: rule.name,
      expectedAmount: rule.expectedAmount ? toMoneyString(rule.expectedAmount.toString()) : null,
      isVariable: rule.isVariable,
      currency: rule.currency,
      frequency: rule.frequency,
      dayOfMonth: rule.dayOfMonth,
      categoryId: rule.categoryId,
      accountId: rule.accountId,
      contractId: rule.contractId,
      responsiblePersonId: rule.responsiblePersonId,
      startDate: formatIso(rule.startDate),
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
      contractId?: string;
      responsiblePersonId?: string;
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

    if (input.accountId) {
      const account = await this.prisma.financialAccount.findFirst({
        where: { id: input.accountId, householdId },
        select: { id: true },
      });
      if (!account) throw new NotFoundException('Conta não encontrada.');
    }

    if (input.contractId) await this.assertContract(householdId, input.contractId, input.currency);
    if (input.responsiblePersonId) await assertPerson(this.prisma, householdId, input.responsiblePersonId);

    await this.assertNoDuplicate(householdId, {
      name: input.name,
      frequency: input.frequency,
      currency: input.currency,
      accountId: input.accountId ?? null,
    });

    const ruleId = newId();
    const rule = await this.prisma.$transaction(async (tx) => {
      if (input.contractId) await this.lockContract(tx, householdId, input.contractId, input.currency);
      return tx.recurringRule.create({
      data: {
        id: ruleId,
        householdId,
        name: input.name,
        categoryId: input.categoryId,
        accountId: input.accountId,
        contractId: input.contractId,
        responsiblePersonId: input.responsiblePersonId,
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
    });

    await this.generateCharges(householdId, ruleId, 6);
    return rule;
  }

  /** The contract must be of this household and in the rule's currency. */
  private async assertContract(householdId: string, contractId: string, currency: string): Promise<void> {
    const contract = await this.prisma.contract.findFirst({
      where: { id: contractId, householdId },
      select: { currency: true },
    });
    if (!contract) throw new NotFoundException('Contrato não encontrado.');
    if (contract.currency !== currency.toUpperCase()) {
      throw new BadRequestException(`A recorrência tem de usar a moeda do contrato (${contract.currency}).`);
    }
  }

  /** Holds the contract's currency still while a rule is linked to it. */
  private async lockContract(tx: Prisma.TransactionClient, householdId: string, contractId: string, currency: string) {
    const [locked] = await tx.$queryRaw<Array<{ currency: string }>>`
      SELECT currency::text AS currency FROM contracts
      WHERE id = ${contractId}::uuid AND "householdId" = ${householdId}::uuid FOR SHARE`;
    if (!locked || locked.currency !== currency.toUpperCase()) {
      throw new BadRequestException('O contrato foi alterado entretanto. Atualize e tente de novo.');
    }
  }

  /** Duas recorrências ativas iguais gerariam cobranças esperadas duplicadas. */
  private async assertNoDuplicate(
    householdId: string,
    r: { name: string; frequency: Frequency; currency: string; accountId: string | null },
    exceptId?: string,
  ): Promise<void> {
    const dup = await this.prisma.recurringRule.findFirst({
      where: {
        householdId,
        isActive: true,
        name: { equals: likeLiteral(r.name.trim()), mode: 'insensitive' },
        frequency: r.frequency,
        currency: r.currency.toUpperCase(),
        accountId: r.accountId,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (dup) {
      throw new ConflictException('Já existe uma recorrência ativa com o mesmo nome, frequência, moeda e conta.');
    }
  }

  /**
   * Edita, pausa ou reativa uma recorrência.
   *
   * As cobranças esperadas ainda por chegar (EXPECTED) são descartáveis: ao
   * pausar, reativar ou mudar o calendário/valor são apagadas e regeneradas,
   * por isso nunca coexistem datas antigas e novas (sem duplicados). As
   * já encontradas (MATCHED) ou assinaladas (MISSING) são histórico e nunca se tocam.
   */
  async update(
    householdId: string,
    id: string,
    input: {
      name?: string;
      categoryId?: string | null;
      accountId?: string | null;
      contractId?: string | null;
      responsiblePersonId?: string | null;
      expectedAmount?: string | null;
      isVariable?: boolean;
      frequency?: Frequency;
      dayOfMonth?: number | null;
      toleranceDays?: number;
      variancePercent?: string;
      isActive?: boolean;
    },
    actorId?: string,
  ) {
    const rule = await this.prisma.recurringRule.findFirst({ where: { id, householdId } });
    if (!rule) throw new NotFoundException('Recorrência não encontrada.');

    if (input.categoryId) {
      const c = await this.prisma.category.findFirst({ where: { id: input.categoryId, householdId }, select: { id: true } });
      if (!c) throw new NotFoundException('Categoria não encontrada.');
    }
    if (input.accountId) {
      const a = await this.prisma.financialAccount.findFirst({ where: { id: input.accountId, householdId }, select: { id: true } });
      if (!a) throw new NotFoundException('Conta não encontrada.');
    }

    if (input.contractId) await this.assertContract(householdId, input.contractId, rule.currency);
    if (input.responsiblePersonId) {
      await assertPerson(this.prisma, householdId, input.responsiblePersonId, rule.responsiblePersonId);
    }

    const nowActive = input.isActive ?? rule.isActive;
    const name = input.name?.trim() ?? rule.name;
    const frequency = input.frequency ?? rule.frequency;
    const accountId = input.accountId === undefined ? rule.accountId : input.accountId;
    if (nowActive) {
      await this.assertNoDuplicate(householdId, { name, frequency, currency: rule.currency, accountId }, id);
    }

    const amountChanged =
      input.expectedAmount !== undefined &&
      (input.expectedAmount === null ? rule.expectedAmount !== null : !rule.expectedAmount || !rule.expectedAmount.equals(input.expectedAmount));
    const scheduleChanged =
      (input.frequency !== undefined && input.frequency !== rule.frequency) ||
      (input.dayOfMonth !== undefined && input.dayOfMonth !== rule.dayOfMonth);
    const toggled = nowActive !== rule.isActive;

    const todayCivil = await householdToday(this.prisma, householdId);

    await this.prisma.$transaction(async (tx) => {
      if (input.contractId) await this.lockContract(tx, householdId, input.contractId, rule.currency);
      await tx.recurringRule.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
          ...(input.contractId !== undefined ? { contractId: input.contractId } : {}),
          ...(input.responsiblePersonId !== undefined ? { responsiblePersonId: input.responsiblePersonId } : {}),
          ...(input.expectedAmount !== undefined
            ? { expectedAmount: input.expectedAmount === null ? null : new Prisma.Decimal(input.expectedAmount) }
            : {}),
          ...(input.isVariable !== undefined
            ? { isVariable: input.isVariable }
            : input.expectedAmount !== undefined
              ? { isVariable: input.expectedAmount === null }
              : {}),
          ...(input.frequency !== undefined ? { frequency } : {}),
          ...(input.dayOfMonth !== undefined ? { dayOfMonth: input.dayOfMonth } : {}),
          ...(input.toleranceDays !== undefined ? { toleranceDays: input.toleranceDays } : {}),
          ...(input.variancePercent !== undefined ? { variancePercent: new Prisma.Decimal(input.variancePercent) } : {}),
          isActive: nowActive,
        },
      });

      if (toggled) {
        await tx.expectedCharge.deleteMany({ where: { ruleId: id, status: 'EXPECTED' } });
      } else if (nowActive && (scheduleChanged || amountChanged)) {
        await tx.expectedCharge.deleteMany({ where: { ruleId: id, status: 'EXPECTED', dueDate: { gte: todayCivil } } });
      }

      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: toggled ? (nowActive ? 'recurring.resumed' : 'recurring.paused') : 'recurring.updated',
          entityType: 'RecurringRule',
          entityId: id,
        },
      });
    });

    if (nowActive) await this.generateCharges(householdId, id, 6);
    return { id, isActive: nowActive };
  }

  /**
   * A charge that will not arrive (D17): it stops being expected or missing, with
   * the reason. The row and its history stay; no money is recorded.
   */
  async dismissCharge(householdId: string, chargeId: string, reason: string, actorId?: string) {
    const why = reason.trim();
    if (!why) throw new BadRequestException('Indique o motivo.');
    const charge = await this.prisma.expectedCharge.findFirst({ where: { id: chargeId, rule: { householdId } }, select: { ruleId: true, dueDate: true } });
    if (!charge) throw new NotFoundException('Cobrança esperada não encontrada.');
    return this.prisma.$transaction(async (tx) => {
      // Conditional: a payment matched at the same moment wins or loses whole.
      const { count } = await tx.expectedCharge.updateMany({
        where: { id: chargeId, status: { in: ['EXPECTED', 'MISSING'] } },
        data: { status: 'DISMISSED', dismissedAt: new Date(), dismissedById: actorId, dismissReason: why },
      });
      if (count !== 1) throw new ConflictException('Esta cobrança já foi liquidada ou descartada.');
      await closeMissingAlert(tx, householdId, chargeId, `Cobrança descartada: ${why}`);
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'recurring.charge_dismissed',
          entityType: 'ExpectedCharge',
          entityId: chargeId,
          reason: `${why} (vencimento ${formatIso(charge.dueDate)}, recorrência ${charge.ruleId})`,
          changedFields: ['status'],
        },
      });
      return { id: chargeId, status: 'DISMISSED' as const };
    });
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
    // Pausada: não há cobranças a esperar (e nenhuma ausência a assinalar).
    if (!rule.isActive) return 0;

    const dates = nextDueDates(
      rule.startDate,
      rule.frequency,
      rule.dayOfMonth,
      occurrences,
      await householdToday(this.prisma, householdId),
    );
    // A period already settled or reported keeps its one charge, also after the
    // day of the rule changes.
    const history = await this.prisma.expectedCharge.findMany({
      where: { ruleId, status: { not: 'EXPECTED' } },
      select: { dueDate: true },
    });
    let created = 0;

    for (const dueDate of dates) {
      if (rule.endDate && dueDate > rule.endDate) break;
      if (history.some((h) => samePeriod(rule.frequency, h.dueDate, dueDate))) continue;

      const existing = await this.prisma.expectedCharge.findUnique({
        where: { ruleId_dueDate: { ruleId, dueDate } },
        select: { id: true },
      });
      if (existing) continue;

      // Skips a duplicate: the periodic top-up and an edit can run at once.
      const inserted = await this.prisma.expectedCharge.createMany({
        data: [
          {
            id: newId(),
            ruleId,
            dueDate,
            expectedAmount: rule.expectedAmount,
            currency: rule.currency,
            status: 'EXPECTED',
          },
        ],
        skipDuplicates: true,
      });
      created += inserted.count;
    }

    return created;
  }

  /**
   * Deteta cobranças esperadas que passaram da tolerância sem aparecer.
   *
   * Este é o sinal de AUSÊNCIA. Produz uma divergência com evidência e um item
   * na Financial Inbox.
   */
  async detectMissingCharges(householdId: string, reference?: Date): Promise<number> {
    const now = reference ?? (await householdToday(this.prisma, householdId));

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

      const raised = await this.prisma.$transaction(async (tx) => {
        // Conditional: the candidates were read before. A charge paid, dismissed,
        // removed or already reported since then is left alone (CON-004, CON-003).
        const { count } = await tx.expectedCharge.updateMany({
          where: { id: charge.id, status: 'EXPECTED', dueDate: charge.dueDate, rule: { isActive: true } },
          data: { status: 'MISSING' },
        });
        if (count !== 1) return false;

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
            },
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
        return true;
      });

      if (raised) flagged += 1;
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
    let variancePercent: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      // Lock order (ADR-0027): the movement, then the charge. Everything that is
      // validated is read after the lock, so a second match, a cancellation or a
      // pairing of this movement waits for this one, or is seen by it (CON-015).
      await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;

      const found = await tx.expectedCharge.findFirst({
        where: { id: chargeId, rule: { householdId } },
        select: { id: true },
      });
      if (!found) throw new NotFoundException('Cobrança esperada não encontrada.');

      const transaction = await tx.transaction.findFirst({
        where: { id: transactionId, householdId },
        include: { postings: { where: { categoryId: { not: null } } } },
      });
      if (!transaction) throw new NotFoundException('Transação não encontrada.');

      const line = transaction.postings[0];
      if (transaction.status === 'CANCELLED' || (transaction.kind !== 'EXPENSE' && transaction.kind !== 'INCOME') || !line) {
        throw new BadRequestException('Só uma despesa ou receita ativa pode liquidar uma cobrança.');
      }
      if (transaction.expectedChargeId) throw new BadRequestException('Esta transação já está ligada a outra cobrança.');

      // Conditional: two matches of the same charge cannot both succeed.
      const { count } = await tx.expectedCharge.updateMany({
        where: { id: chargeId, status: { in: ['EXPECTED', 'MISSING'] } },
        data: { status: 'MATCHED' },
      });
      if (count !== 1) throw new ConflictException('Esta cobrança já foi liquidada ou descartada.');

      // Read after the write: the row cannot change until commit. A refusal below
      // rolls the status back.
      const charge = await tx.expectedCharge.findUniqueOrThrow({ where: { id: chargeId }, include: { rule: true } });
      if (line.currency !== charge.currency) {
        throw new BadRequestException(`A transação tem de ser em ${charge.currency}.`);
      }
      const actual = line.amount.abs();

      await tx.transaction.update({
        where: { id: transactionId },
        data: { expectedChargeId: chargeId },
      });
      await closeMissingAlert(tx, householdId, chargeId);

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
              },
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
