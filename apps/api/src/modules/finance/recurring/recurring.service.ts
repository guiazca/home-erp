import { householdToday } from '../../../shared/household-today';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type Frequency, type RecurringRule } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { assertAccountIdsVisible, hiddenAccountIds, type Viewer } from '../../../platform/visibility/holder-visibility';
import { newId } from '../../../shared/id';
import { assertPerson } from '../../../platform/people/assert-person';
import { likeLiteral } from '../../../shared/like';
import { addDays, formatIso, toCivil } from '../../../shared/dates';
import { isCurrentPeriod, nextDueDates, samePeriod } from './due-dates';
import { closeMissingAlert } from './charge-alerts';
import { chargeKey, loadSchedules } from './bill-substitution';
import { moneyDigits, percentText, toMoneyString } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { textOrCode, activeLocale } from '../../../shared/error-catalog';
import { actorTypeOf } from '../../../shared/audit-actor';
import { dueOnOrAfter, planEnd, type BillingTiming, type Schedule } from './end-plan';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

/** The schedule a rule's charges follow. */
function scheduleOf(rule: { startDate: Date; frequency: Frequency; dayOfMonth: number | null }): Schedule {
  return { startDate: rule.startDate, frequency: rule.frequency, dayOfMonth: rule.dayOfMonth };
}

/**
 * The last day a charge of this rule may fall on. `ADVANCE`: the cancel date. `ARREARS`: the
 * first due date on or after it, which is when the partial final charge is made.
 */
function cutoffOf(rule: {
  startDate: Date;
  frequency: Frequency;
  dayOfMonth: number | null;
  endDate: Date | null;
  billingTiming: BillingTiming;
}): Date | null {
  if (!rule.endDate) return null;
  return rule.billingTiming === 'ARREARS' ? dueOnOrAfter(scheduleOf(rule), rule.endDate) : rule.endDate;
}

/** Charges kept ahead of today. */
const OCCURRENCES_AHEAD = 6;
/** Periods recovered after a long stop, newest first: ten years of a weekly rule. */
const CATCH_UP_LIMIT = 520;
/** More than the weeks of any stop worth walking through. */
const CATCH_UP_SCAN = 5200;

/** A due date inside a sentence, as the installation language writes dates. */
const readableDate = (date: Date) =>
  new Intl.DateTimeFormat(activeLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(date);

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
  private readonly logger = new Logger(RecurringService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Recorrência visível ao utilizador; oculta = 404 (ADR-0050). */
  async assertRuleVisible(householdId: string, ruleId: string, viewer: Viewer): Promise<void> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const rule = await this.prisma.recurringRule.findFirst({
      where: { id: ruleId, householdId, ...visibleRulesWhere(hidden) },
      select: { id: true },
    });
    if (!rule) throw new NotFoundException({ messageCode: 'RECURRING_NOT_FOUND' });
  }

  /** Cobrança visível se a recorrência a que pertence for visível. */
  async assertChargeVisible(householdId: string, chargeId: string, viewer: Viewer): Promise<void> {
    const charge = await this.prisma.expectedCharge.findFirst({
      where: { id: chargeId, rule: { householdId } },
      select: { ruleId: true },
    });
    if (!charge) throw new NotFoundException({ messageCode: 'RECURRING_CHARGE_NOT_FOUND' });
    await this.assertRuleVisible(householdId, charge.ruleId, viewer);
  }

  /** Conta usada numa recorrência tem de ser visível. */
  assertAccountsVisible(householdId: string, accountId: string | null | undefined, viewer: Viewer): Promise<void> {
    return assertAccountIdsVisible(this.prisma, householdId, [accountId], viewer);
  }

  async list(householdId: string, viewer: Viewer) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const rules = await this.prisma.recurringRule.findMany({
      where: { householdId, ...visibleRulesWhere(hidden) },
      include: {
        category: { select: { name: true } },
        account: { select: { name: true } },
        charges: { orderBy: { dueDate: 'asc' }, where: { status: { in: ['EXPECTED', 'MISSING'] } }, take: 3 },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    // Só a contagem: a lista de cada regra pagina-se em listDismissed.
    const discarded = await this.prisma.expectedCharge.groupBy({
      by: ['ruleId'],
      where: { rule: { householdId }, status: 'DISMISSED' },
      _count: { _all: true },
    });
    const discardedByRule = new Map(discarded.map((d) => [d.ruleId, d._count._all]));
    const today = await householdToday(this.prisma, householdId);

    return rules.map((rule) => ({
      dismissedCount: discardedByRule.get(rule.id) ?? 0,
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
      endDate: rule.endDate ? formatIso(rule.endDate) : null,
      billingTiming: rule.billingTiming,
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
        // The same rule as the calendar: the due day itself is not overdue yet.
        overdue: c.dueDate < today,
      })),
    }));
  }

  /**
   * Cobranças descartadas de uma regra, mais recentes primeiro, por páginas.
   * O cursor tem de ser uma cobrança desta regra: qualquer outro não revela posição.
   */
  async listDismissed(householdId: string, ruleId: string, viewer: Viewer, filters: { cursor?: string; limit?: number } = {}) {
    await this.assertRuleVisible(householdId, ruleId, viewer);

    const limit = Math.min(filters.limit ?? 20, 200);

    if (filters.cursor) {
      const owned = await this.prisma.expectedCharge.findFirst({ where: { id: filters.cursor, ruleId }, select: { id: true } });
      if (!owned) return { items: [], nextCursor: null };
    }

    const rows = await this.prisma.expectedCharge.findMany({
      // The cursor was validated above by ruleId, so it is a charge of this rule. The OR keeps
      // it in the query so that `skip: 1` drops the cursor row itself, not the next row. DISMISSED
      // is terminal, so the row should not leave the filter in practice: the OR is defensive.
      where: filters.cursor ? { ruleId, OR: [{ status: 'DISMISSED' }, { id: filters.cursor }] } : { ruleId, status: 'DISMISSED' },
      // The unique [ruleId, dueDate] already gives a stable date order; `id` is only a defensive tiebreak.
      orderBy: [{ dueDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: page.map((c) => ({ id: c.id, dueDate: formatIso(c.dueDate), reason: c.dismissReason })),
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
    };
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
      /** Last day a charge may fall on. Empty = open-ended. */
      endDate?: Date;
      /** How the rule is paid when it ends mid-cycle. Default `ADVANCE`. */
      billingTiming?: BillingTiming;
      /** The pre-filled final charge, as the owner corrected it. `ARREARS` only. */
      endEstimate?: string;
      toleranceDays?: number;
      variancePercent?: string;
    },
    actorId?: string,
  ) {
    if (input.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: input.categoryId, householdId },
      });
      if (!category) throw new NotFoundException({ messageCode: 'RECURRING_CATEGORY_NOT_FOUND' });
    }

    if (input.accountId) {
      const account = await this.prisma.financialAccount.findFirst({
        where: { id: input.accountId, householdId },
        select: { id: true },
      });
      if (!account) throw new NotFoundException({ messageCode: 'RECURRING_ACCOUNT_NOT_FOUND' });
    }

    if (input.expectedAmount) assertCurrencyPrecision(input.expectedAmount, input.currency, 'expectedAmount');
    if (input.contractId) await this.assertContract(householdId, input.contractId, input.currency);
    if (input.responsiblePersonId) await assertPerson(this.prisma, householdId, input.responsiblePersonId);

    // Stored as it is compared: spaces around it never make a second rule (CON-002).
    const name = input.name.trim();
    if (!name) throw new BadRequestException({ messageCode: 'RECURRING_NAME_REQUIRED' });

    if (input.endDate && input.endDate < input.startDate) {
      throw new BadRequestException({ messageCode: 'RECURRING_END_BEFORE_START' });
    }
    if (input.endEstimate) assertCurrencyPrecision(input.endEstimate, input.currency, 'endEstimate');
    const billingTiming: BillingTiming = input.billingTiming ?? 'ADVANCE';

    const ruleId = newId();
    // One transaction: two identical requests take turns, and a rule never
    // exists without its charges (CON-002).
    return this.prisma.$transaction(async (tx) => {
      await this.lockRules(tx, householdId);
      if (input.contractId) await this.lockContract(tx, householdId, input.contractId, input.currency);
      await this.assertNoDuplicate(tx, householdId, {
        name,
        frequency: input.frequency,
        currency: input.currency,
        accountId: input.accountId ?? null,
      });
      const rule = await tx.recurringRule.create({
        data: {
          id: ruleId,
          householdId,
          name,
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
          endDate: input.endDate ?? null,
          billingTiming,
          toleranceDays: input.toleranceDays ?? 5,
          variancePercent: new Prisma.Decimal(input.variancePercent ?? '10'),
        },
      });
      await this.materialise(tx, rule, await householdToday(tx, householdId), { catchUp: false });
      await this.syncFinalCharge(tx, rule, input.endEstimate);
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'recurring.created',
          entityType: 'RecurringRule',
          entityId: ruleId,
          changes: auditChanges(null, rule, [
            'name',
            'expectedAmount',
            'currency',
            'frequency',
            'dayOfMonth',
            'startDate',
            'endDate',
            'accountId',
            'categoryId',
            'contractId',
            'isActive',
          ]),
        },
      });
      return rule;
    });
  }

  /** The contract must be of this household and in the rule's currency. */
  private async assertContract(householdId: string, contractId: string, currency: string): Promise<void> {
    const contract = await this.prisma.contract.findFirst({
      where: { id: contractId, householdId },
      select: { currency: true },
    });
    if (!contract) throw new NotFoundException({ messageCode: 'RECURRING_CONTRACT_NOT_FOUND' });
    if (contract.currency !== currency.toUpperCase()) {
      throw new BadRequestException({ messageCode: 'RECURRING_CURRENCY_MISMATCH', messageParams: { currency: contract.currency } });
    }
  }

  /** Holds the contract's currency still while a rule is linked to it. */
  private async lockContract(tx: Prisma.TransactionClient, householdId: string, contractId: string, currency: string) {
    const [locked] = await tx.$queryRaw<Array<{ currency: string }>>`
      SELECT currency::text AS currency FROM finance.contracts
      WHERE id = ${contractId}::uuid AND "householdId" = ${householdId}::uuid FOR SHARE`;
    if (!locked || locked.currency !== currency.toUpperCase()) {
      throw new BadRequestException({ messageCode: 'RECURRING_CONTRACT_CHANGED_CONCURRENTLY' });
    }
  }

  /** Lock 1 of ADR-0027: rules of a household are created and edited one at a time. */
  private async lockRules(tx: Prisma.TransactionClient, householdId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recurring-rules:${householdId}`}))`;
  }

  /**
   * Lock 3 of ADR-0027: the rule, read after the lock. Whoever generates or edits
   * its charges holds it, so none of them works from a stale rule (CON-009).
   */
  private async lockRule(tx: Prisma.TransactionClient, householdId: string, id: string): Promise<RecurringRule> {
    await tx.$queryRaw`SELECT id FROM finance.recurring_rules WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
    const rule = await tx.recurringRule.findFirst({ where: { id, householdId } });
    if (!rule) throw new NotFoundException({ messageCode: 'RECURRING_NOT_FOUND' });
    return rule;
  }

  /** Duas recorrências ativas iguais gerariam cobranças esperadas duplicadas. */
  private async assertNoDuplicate(
    tx: Prisma.TransactionClient,
    householdId: string,
    r: { name: string; frequency: Frequency; currency: string; accountId: string | null },
    exceptId?: string,
  ): Promise<void> {
    const dup = await tx.recurringRule.findFirst({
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
      throw new ConflictException({ messageCode: 'RECURRING_DUPLICATE_ACTIVE' });
    }
  }

  /**
   * Edita, pausa ou reativa uma recorrência.
   *
   * O que já venceu (vencimento até hoje, inclusive) é um registo e nunca se
   * apaga nem muda de data (D10). Um valor novo aplica-se do dia de hoje em
   * diante, incluindo a que vence hoje. Só as cobranças EXPECTED por vencer são
   * substituíveis, e a do período corrente apenas quando o calendário novo lhe dá
   * uma data que ainda não passou. As encontradas, em falta ou descartadas são
   * histórico e nunca se tocam.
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
      /** `null` removes the end date: the rule is open-ended again. */
      endDate?: Date | null;
      billingTiming?: BillingTiming;
      /** The pre-filled final charge, as the owner corrected it. `ARREARS` only. */
      endEstimate?: string;
    },
    actorId?: string,
  ) {
    const rule = await this.prisma.recurringRule.findFirst({ where: { id, householdId } });
    if (!rule) throw new NotFoundException({ messageCode: 'RECURRING_NOT_FOUND' });

    if (input.endEstimate) assertCurrencyPrecision(input.endEstimate, rule.currency, 'endEstimate');

    if (input.categoryId) {
      const c = await this.prisma.category.findFirst({ where: { id: input.categoryId, householdId }, select: { id: true } });
      if (!c) throw new NotFoundException({ messageCode: 'RECURRING_CATEGORY_NOT_FOUND' });
    }
    if (input.accountId) {
      const a = await this.prisma.financialAccount.findFirst({ where: { id: input.accountId, householdId }, select: { id: true } });
      if (!a) throw new NotFoundException({ messageCode: 'RECURRING_ACCOUNT_NOT_FOUND' });
    }

    if (input.contractId) await this.assertContract(householdId, input.contractId, rule.currency);
    if (input.responsiblePersonId) {
      await assertPerson(this.prisma, householdId, input.responsiblePersonId, rule.responsiblePersonId);
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockRules(tx, householdId);
      if (input.contractId) await this.lockContract(tx, householdId, input.contractId, rule.currency);
      // Everything below is decided from the rule as it is under the lock.
      const current = await this.lockRule(tx, householdId, id);
      if (input.expectedAmount) {
        assertCurrencyPrecision(input.expectedAmount, current.currency, 'expectedAmount', current.expectedAmount?.toString());
      }

      const nowActive = input.isActive ?? current.isActive;
      // FIN-107: a name of spaces only is refused, as create does, instead of being saved empty.
      if (input.name !== undefined && !input.name.trim()) {
        throw new BadRequestException({ messageCode: 'RECURRING_NAME_REQUIRED' });
      }
      const name = input.name?.trim() ?? current.name;
      const frequency = input.frequency ?? current.frequency;
      const accountId = input.accountId === undefined ? current.accountId : input.accountId;
      if (nowActive) {
        await this.assertNoDuplicate(tx, householdId, { name, frequency, currency: current.currency, accountId }, id);
      }

      const amountChanged =
        input.expectedAmount !== undefined &&
        (input.expectedAmount === null
          ? current.expectedAmount !== null
          : !current.expectedAmount || !current.expectedAmount.equals(input.expectedAmount));
      const scheduleChanged =
        (input.frequency !== undefined && input.frequency !== current.frequency) ||
        (input.dayOfMonth !== undefined && input.dayOfMonth !== current.dayOfMonth);
      const toggled = nowActive !== current.isActive;
      const endDate = input.endDate === undefined ? current.endDate : input.endDate;
      if (endDate && endDate < current.startDate) {
        throw new BadRequestException({ messageCode: 'RECURRING_END_BEFORE_START' });
      }
      const endChanged = input.endDate !== undefined && (input.endDate?.getTime() ?? null) !== (current.endDate?.getTime() ?? null);
      const timingChanged = input.billingTiming !== undefined && input.billingTiming !== current.billingTiming;
      // The partial final charge of an ARREARS end is the one that may need a new amount.
      const oldFinal = current.billingTiming === 'ARREARS' ? cutoffOf(current) : null;
      const finalChanged = endChanged || timingChanged || amountChanged || scheduleChanged || input.endEstimate !== undefined;

      const today = await householdToday(tx, householdId);
      // What was owed while the rule ran as it was is recorded before it changes.
      if (current.isActive) {
        // A pause expects nothing more: only what is due by today is recorded.
        await this.materialise(tx, current, today, { catchUp: true, until: nowActive ? undefined : today });
      }

      const updated = await tx.recurringRule.update({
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
          ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
          ...(input.billingTiming !== undefined ? { billingTiming: input.billingTiming } : {}),
          ...(input.toleranceDays !== undefined ? { toleranceDays: input.toleranceDays } : {}),
          ...(input.variancePercent !== undefined ? { variancePercent: new Prisma.Decimal(input.variancePercent) } : {}),
          isActive: nowActive,
        },
      });

      // Pausing, and resuming, drop only what is not due yet.
      if (toggled) await tx.expectedCharge.deleteMany({ where: { ruleId: id, status: 'EXPECTED', dueDate: { gt: today } } });
      // A new amount also applies to the charge due today, whether or not the rule is paused or resumed with it.
      if (amountChanged && (toggled || nowActive)) {
        await tx.expectedCharge.updateMany({
          where: { ruleId: id, status: 'EXPECTED', dueDate: { gte: today } },
          data: { expectedAmount: updated.expectedAmount },
        });
      }
      if (!toggled && nowActive && scheduleChanged) await this.reschedule(tx, current.frequency, updated, today);
      // A charge that falls after the new end is not owed. One already due stays as a record (D10).
      if ((endChanged || timingChanged) && updated.endDate) {
        const cutoff = cutoffOf(updated) ?? today;
        const bound = cutoff > today ? cutoff : today;
        await tx.expectedCharge.deleteMany({ where: { ruleId: id, status: 'EXPECTED', dueDate: { gt: bound } } });
      }
      // No catch-up here: the periods of a pause are not owed.
      if (nowActive) await this.materialise(tx, updated, today, { catchUp: false });
      if (nowActive && finalChanged) {
        // The old partial charge goes back to the rule's amount; the new one is pre-filled below.
        if (oldFinal) {
          await tx.expectedCharge.updateMany({
            where: { ruleId: id, status: 'EXPECTED', dueDate: oldFinal },
            data: { expectedAmount: updated.expectedAmount },
          });
        }
        await this.syncFinalCharge(tx, updated, input.endEstimate);
      }

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: toggled ? (nowActive ? 'recurring.resumed' : 'recurring.paused') : 'recurring.updated',
          entityType: 'RecurringRule',
          entityId: id,
          changes: auditChanges(current, updated, [
            'name',
            'expectedAmount',
            'currency',
            'frequency',
            'dayOfMonth',
            'startDate',
            'endDate',
            'accountId',
            'categoryId',
            'contractId',
            'isActive',
          ]),
        },
      });
      return { id, isActive: nowActive };
    });
  }

  /**
   * Replaces the charges that are not due yet after the schedule changed. The one
   * of the current period stays as it is when the new schedule has no date left in
   * that period: it is neither lost nor expected twice (DOM-003).
   */
  private async reschedule(tx: Prisma.TransactionClient, previous: Frequency, rule: RecurringRule, today: Date): Promise<void> {
    const open = await tx.expectedCharge.findMany({
      where: { ruleId: rule.id, status: 'EXPECTED', dueDate: { gt: today } },
      select: { id: true, dueDate: true },
    });
    const upcoming = nextDueDates(rule.startDate, rule.frequency, rule.dayOfMonth, OCCURRENCES_AHEAD, today);
    const replaced = open.filter(({ dueDate }) => {
      // A date the new schedule has too is the same charge.
      if (upcoming.some((d) => d.getTime() === dueDate.getTime())) return false;
      return !isCurrentPeriod(previous, dueDate, today) || upcoming.some((d) => samePeriod(previous, dueDate, d));
    });
    if (replaced.length === 0) return;
    await tx.expectedCharge.deleteMany({ where: { id: { in: replaced.map((c) => c.id) }, status: 'EXPECTED' } });
  }

  /**
   * A charge that will not arrive (D17): it stops being expected or missing, with
   * the reason. The row and its history stay; no money is recorded.
   */
  async dismissCharge(householdId: string, chargeId: string, reason: string, actorId?: string) {
    const why = reason.trim();
    if (!why) throw new BadRequestException({ messageCode: 'RECURRING_REASON_REQUIRED' });
    const charge = await this.prisma.expectedCharge.findFirst({
      where: { id: chargeId, rule: { householdId } },
      select: { ruleId: true, dueDate: true },
    });
    if (!charge) throw new NotFoundException({ messageCode: 'RECURRING_EXPECTED_CHARGE_NOT_FOUND' });
    return this.prisma.$transaction(async (tx) => {
      // Conditional: a payment matched at the same moment wins or loses whole.
      const { count } = await tx.expectedCharge.updateMany({
        where: { id: chargeId, rule: { householdId }, status: { in: ['EXPECTED', 'MISSING'] } },
        data: { status: 'DISMISSED', dismissedAt: new Date(), dismissedById: actorId, dismissReason: why },
      });
      if (count !== 1) throw new ConflictException({ messageCode: 'RECURRING_CHARGE_ALREADY_SETTLED' });
      await closeMissingAlert(tx, householdId, chargeId, textOrCode('RECURRING_ALERT_CHARGE_DISMISSED', { reason: why }));
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'recurring.charge_dismissed',
          entityType: 'ExpectedCharge',
          entityId: chargeId,
          reason: textOrCode('RECURRING_AUDIT_DISMISS_REASON', {
            reason: why,
            dueDate: formatIso(charge.dueDate),
            ruleId: charge.ruleId,
          }),
          changedFields: ['status'],
          changes: auditChanges(null, { status: 'DISMISSED' }, ['status']),
        },
      });
      return { id: chargeId, status: 'DISMISSED' as const };
    });
  }

  /**
   * Materializa as próximas ocorrências esperadas e, depois de uma paragem, os
   * períodos em falta desde a última cobrança.
   *
   * Idempotente por período: correr duas vezes, ou em paralelo, não duplica.
   */
  async generateCharges(householdId: string, ruleId: string, occurrences = OCCURRENCES_AHEAD): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const rule = await this.lockRule(tx, householdId, ruleId);
      // Pausada: não há cobranças a esperar (e nenhuma ausência a assinalar).
      if (!rule.isActive) return 0;
      return this.materialise(tx, rule, await householdToday(tx, householdId), { catchUp: true, occurrences });
    });
  }

  /**
   * Pre-fills the final charge of an `ARREARS` end with the days used. The charge is created if
   * it is not there yet. A full charge (cancelled on a due date, or a variable bill with no
   * amount) keeps the rule's amount.
   */
  private async syncFinalCharge(tx: Prisma.TransactionClient, rule: RecurringRule, estimateOverride?: string): Promise<void> {
    if (!rule.endDate || rule.billingTiming !== 'ARREARS') return;
    const plan = planEnd(
      scheduleOf(rule),
      rule.endDate,
      'ARREARS',
      rule.expectedAmount?.toString() ?? null,
      estimateOverride,
      rule.currency,
    );
    if (plan.estimate === null) return;
    const amount = new Prisma.Decimal(plan.estimate);
    await tx.expectedCharge.createMany({
      data: [
        {
          id: newId(),
          ruleId: rule.id,
          dueDate: plan.cutoff,
          expectedAmount: amount,
          currency: rule.currency,
          status: 'EXPECTED' as const,
        },
      ],
      skipDuplicates: true,
    });
    await tx.expectedCharge.updateMany({
      where: { ruleId: rule.id, status: 'EXPECTED', dueDate: plan.cutoff },
      data: { expectedAmount: amount },
    });
  }

  /** The only writer of new charges. The caller holds the lock of the rule, or has just created it. */
  private async materialise(
    tx: Prisma.TransactionClient,
    rule: RecurringRule,
    today: Date,
    { catchUp, occurrences = OCCURRENCES_AHEAD, until }: { catchUp: boolean; occurrences?: number; until?: Date },
  ): Promise<number> {
    const cutoff = cutoffOf(rule);
    // A period that has a charge, in any state and also after the day of the rule
    // changes, never gets a second one.
    const existing = await tx.expectedCharge.findMany({ where: { ruleId: rule.id }, select: { dueDate: true } });
    const dates = [
      ...(catchUp ? this.missedDates(rule, existing, today) : []),
      ...nextDueDates(rule.startDate, rule.frequency, rule.dayOfMonth, occurrences, today),
    ].filter(
      (dueDate) =>
        (!until || dueDate <= until) &&
        (!cutoff || dueDate <= cutoff) &&
        !existing.some((c) => samePeriod(rule.frequency, c.dueDate, dueDate)),
    );
    if (dates.length === 0) return 0;

    const inserted = await tx.expectedCharge.createMany({
      data: dates.map((dueDate) => ({
        id: newId(),
        ruleId: rule.id,
        dueDate,
        expectedAmount: rule.expectedAmount,
        currency: rule.currency,
        status: 'EXPECTED' as const,
      })),
      skipDuplicates: true,
    });
    return inserted.count;
  }

  /** Due dates between the latest charge and today that were never generated (DOM-005). */
  private missedDates(rule: RecurringRule, existing: Array<{ dueDate: Date }>, today: Date): Date[] {
    if (existing.length === 0) return [];
    const latest = existing.reduce((max, c) => (c.dueDate > max ? c.dueDate : max), existing[0]!.dueDate);
    if (latest >= today) return [];
    const missed = nextDueDates(rule.startDate, rule.frequency, rule.dayOfMonth, CATCH_UP_SCAN, addDays(latest, 1)).filter(
      (d) => d < today && !samePeriod(rule.frequency, latest, d),
    );
    if (missed.length > CATCH_UP_LIMIT) {
      this.logger.warn(JSON.stringify({ msg: 'charge_catch_up_truncated', ruleId: rule.id, skipped: missed.length - CATCH_UP_LIMIT }));
    }
    return missed.slice(-CATCH_UP_LIMIT);
  }

  /**
   * Deteta cobranças esperadas que passaram da tolerância sem aparecer.
   *
   * Este é o sinal de AUSÊNCIA. Produz uma divergência com evidência e um item
   * na Financial Inbox. Uma cobrança que uma fatura do contrato substitui (a
   * regra do calendário) chegou: não é assinalada, e um aviso já aberto fecha-se.
   * Uma recorrência pausada não gera avisos novos.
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

    const arrived = await this.reconcileBilled(householdId, candidates, now);

    let flagged = 0;

    for (const charge of candidates) {
      if (arrived.has(chargeKey(charge.ruleId, formatIso(charge.dueDate)))) continue;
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
            title: textOrCode('RECURRING_DISCREPANCY_MISSING_TITLE', { name: charge.rule.name }),
            explanation: textOrCode('RECURRING_DISCREPANCY_MISSING_EXPLANATION', {
              name: charge.rule.name,
              dueDate: readableDate(charge.dueDate),
              toleranceDays: charge.rule.toleranceDays,
            }),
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
            title: textOrCode('RECURRING_REVIEW_MISSING_TITLE', { name: charge.rule.name }),
            description: textOrCode('RECURRING_REVIEW_MISSING_DESCRIPTION', { dueDate: readableDate(charge.dueDate) }),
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
   * Returns the charges that a bill stands for, among those about to be judged.
   * Those reported as missing before the bill was known go back to expected, so
   * that they are judged again should the bill stop standing for them.
   */
  private async reconcileBilled(
    householdId: string,
    candidates: Array<{ dueDate: Date; rule: { contractId: string | null } }>,
    now: Date,
  ): Promise<Set<string>> {
    const missing = await this.prisma.expectedCharge.findMany({
      where: { rule: { householdId, contractId: { not: null } }, status: 'MISSING' },
      select: { id: true, ruleId: true, dueDate: true },
    });
    const dueDates = [...candidates.filter((c) => c.rule.contractId), ...missing].map((c) => c.dueDate.getTime());
    if (dueDates.length === 0) return new Set();

    const from = new Date(dueDates.reduce((a, b) => Math.min(a, b)));
    const to = new Date(dueDates.reduce((a, b) => Math.max(a, b)));
    const { replacedBy } = await loadSchedules(this.prisma, householdId, { from, to, today: now });

    for (const charge of missing) {
      if (!replacedBy.has(chargeKey(charge.ruleId, formatIso(charge.dueDate)))) continue;
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.expectedCharge.updateMany({
          where: { id: charge.id, status: 'MISSING' },
          data: { status: 'EXPECTED' },
        });
        if (count === 1) {
          await closeMissingAlert(tx, householdId, charge.id, textOrCode('RECURRING_ALERT_BILL_REGISTERED'));
        }
      });
    }
    return new Set(replacedBy.keys());
  }

  /**
   * Liga uma transação existente à cobrança esperada correspondente e avalia a
   * variação face ao esperado.
   */
  async matchCharge(
    householdId: string,
    chargeId: string,
    transactionId: string,
    actorId?: string,
  ): Promise<{ matched: boolean; variancePercent: string | null }> {
    let variancePercent: string | null = null;

    await this.prisma.$transaction(async (tx) => {
      // Lock order (ADR-0027): the movement, then the charge. Everything that is
      // validated is read after the lock, so a second match, a cancellation or a
      // pairing of this movement waits for this one, or is seen by it (CON-015).
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;

      const found = await tx.expectedCharge.findFirst({
        where: { id: chargeId, rule: { householdId } },
        select: { id: true },
      });
      if (!found) throw new NotFoundException({ messageCode: 'RECURRING_EXPECTED_CHARGE_NOT_FOUND' });

      const transaction = await tx.transaction.findFirst({
        where: { id: transactionId, householdId },
        include: { postings: { where: { categoryId: { not: null } } } },
      });
      if (!transaction) throw new NotFoundException({ messageCode: 'RECURRING_TRANSACTION_NOT_FOUND' });

      const line = transaction.postings[0];
      if (transaction.status === 'CANCELLED' || (transaction.kind !== 'EXPENSE' && transaction.kind !== 'INCOME') || !line) {
        throw new BadRequestException({ messageCode: 'RECURRING_SETTLE_ONLY_ACTIVE_EXPENSE_INCOME' });
      }
      // Several category lines: there is no single amount to compare the charge with (senior review 01b FIN-106).
      if (transaction.postings.length > 1) {
        throw new BadRequestException({ messageCode: 'RECURRING_SETTLE_MULTIPLE_CATEGORY_LINES' });
      }
      if (transaction.expectedChargeId) throw new BadRequestException({ messageCode: 'RECURRING_TRANSACTION_ALREADY_LINKED' });

      // Conditional: two matches of the same charge cannot both succeed.
      const { count } = await tx.expectedCharge.updateMany({
        where: { id: chargeId, rule: { householdId }, status: { in: ['EXPECTED', 'MISSING'] } },
        data: { status: 'MATCHED' },
      });
      if (count !== 1) throw new ConflictException({ messageCode: 'RECURRING_CHARGE_ALREADY_SETTLED' });

      // Read after the write: the row cannot change until commit. A refusal below
      // rolls the status back.
      const charge = await tx.expectedCharge.findUniqueOrThrow({ where: { id: chargeId }, include: { rule: true } });
      if (line.currency !== charge.currency) {
        throw new BadRequestException({ messageCode: 'RECURRING_TRANSACTION_CURRENCY', messageParams: { currency: charge.currency } });
      }
      // Senior review 01b FIN-106: a receipt cannot settle an expense charge (or the reverse). The rule's
      // category says which kind it is; a rule without a category accepts either.
      if (charge.rule.categoryId) {
        const ruleCategory = await tx.category.findFirst({
          where: { id: charge.rule.categoryId, householdId },
          select: { type: true },
        });
        if (ruleCategory && ruleCategory.type !== transaction.kind) {
          throw new BadRequestException({ messageCode: 'RECURRING_SETTLE_KIND_MISMATCH' });
        }
      }
      const actual = line.amount.abs();

      await tx.transaction.update({
        where: { id: transactionId },
        data: { expectedChargeId: chargeId },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'recurring.charge.matched',
          entityType: 'ExpectedCharge',
          entityId: chargeId,
          changedFields: ['expectedChargeId'],
        },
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
              title: textOrCode(increased ? 'RECURRING_DISCREPANCY_VARIANCE_TITLE_ABOVE' : 'RECURRING_DISCREPANCY_VARIANCE_TITLE_BELOW', {
                name: charge.rule.name,
              }),
              explanation: textOrCode('RECURRING_DISCREPANCY_VARIANCE_EXPLANATION', {
                expected: moneyDigits(charge.expectedAmount, charge.currency),
                actual: moneyDigits(actual, charge.currency),
                currency: charge.currency,
                delta: moneyDigits(delta, charge.currency),
                percent: percentText(percent),
              }),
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
              title: textOrCode(increased ? 'RECURRING_VARIANCE_TITLE_UP' : 'RECURRING_VARIANCE_TITLE_DOWN', {
                name: charge.rule.name,
                percent: percentText(percent.abs(), 0),
              }),
              description: textOrCode('RECURRING_DISCREPANCY_VARIANCE_DESCRIPTION', {
                expected: moneyDigits(charge.expectedAmount, charge.currency),
                actual: moneyDigits(actual, charge.currency),
                currency: charge.currency,
              }),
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

/** Recorrências de contas ocultas ficam de fora para este utilizador (ADR-0050). */
export function visibleRulesWhere(hidden: readonly string[]): Prisma.RecurringRuleWhereInput {
  if (hidden.length === 0) return {};
  return { OR: [{ accountId: null }, { accountId: { notIn: [...hidden] } }] };
}
