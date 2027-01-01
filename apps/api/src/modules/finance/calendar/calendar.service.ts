import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { statementOutstanding, statementSettled } from '../cards/statement-math';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { textOrCode } from '../../../shared/error-catalog';
import { assertPerson } from '../../../platform/people/assert-person';
import { ACTIVE_ADJUSTMENTS, activePayments, billStanding } from '../contracts/bill-settlement';
import { newId } from '../../../shared/id';
import { chargeKey, loadSchedules } from '../recurring/bill-substitution';
import { addDays, civilDate, formatIso, resolveDayInMonth, toCivil } from '../../../shared/dates';
import { add, toDecimal, toMoneyString, moneyText } from '../../../shared/money';
import { todayIn } from '../../../shared/today';
import { hiddenAccountIds, visibleCardsWhere, type Viewer } from '../../../platform/visibility/holder-visibility';
import { occurrences, type Repeat } from './occurrences';
import { manualOccurrenceDates } from './manual-dates';
import {
  monthlyTotals,
  projectionRows,
  deadlineAlerts,
  noticeDeadline,
  paymentStatus,
  totalsByCurrency,
  withTerminalStatusFlags,
  type CalendarEvent,
  type Source,
  type Status,
} from './events';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

export const MAX_RANGE_DAYS = 400;
/** Overdue lines older than this leave the deadline alerts; they stay in the calendar. */
const ALERT_LOOKBACK_DAYS = 90;

export interface CalendarQuery {
  from: Date;
  to: Date;
  personId?: string;
  accountId?: string;
  source?: Source;
  status?: Status;
  currency?: string;
}

export interface ManualEventInput {
  title?: string;
  kind?: 'TAX' | 'INSURANCE' | 'OTHER';
  description?: string | null;
  startDate?: Date;
  frequency?: Repeat | null;
  endDate?: Date | null;
  amount?: string | null;
  currency?: string | null;
  amountIsEstimate?: boolean;
  personId?: string | null;
  isCancelled?: boolean;
}

const money = (value: { toString(): string }) => toMoneyString(value.toString());

/**
 * The financial calendar. Derived events are computed from their source on every
 * read, so a change at the source is reflected at once and nothing can be
 * duplicated or orphaned. Reading creates no transaction and pays nothing.
 */
@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService) {}

  async events(householdId: string, query: CalendarQuery, now: Date, viewer: Viewer) {
    const { from, to } = query;
    if (to < from) throw new BadRequestException({ messageCode: 'CALENDAR_RANGE_INVERTED' });
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
      throw new BadRequestException({ messageCode: 'CALENDAR_RANGE_TOO_LONG', messageParams: { days: MAX_RANGE_DAYS } });
    }
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { timezone: true },
    });
    // "Today" is the household's civil date, not the server's UTC date.
    const today = todayIn(household.timezone, now);
    // Obligations tied to a hidden account or card are left out for this viewer (ADR-0050).
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const window = { householdId, from, to, today, hidden };

    const all = (
      await Promise.all([
        this.cardStatements(window),
        this.installments(window),
        this.bills(window),
        this.recurring(window),
        this.contracts(window),
        this.warranties(window),
        this.benefitTopUps(window),
        this.manual(window),
      ])
    ).flat();

    const events = all
      .map(withTerminalStatusFlags)
      .filter((e) => !query.personId || e.personId === query.personId)
      .filter((e) => !query.accountId || e.accountId === query.accountId)
      .filter((e) => !query.source || e.source === query.source)
      .filter((e) => !query.status || e.status === query.status)
      .filter((e) => !query.currency || e.currency === query.currency.toUpperCase())
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

    return {
      from: formatIso(from),
      to: formatIso(to),
      today: formatIso(today),
      timezone: household.timezone,
      events,
      totalsByCurrency: totalsByCurrency(events),
    };
  }

  /**
   * Twelve-month projection of commitments (issue #2): the same events as the
   * calendar, grouped by month, currency, person and account. Reads only.
   */
  async projection(householdId: string, query: CalendarQuery, now: Date, viewer: Viewer) {
    const result = await this.events(householdId, query, now, viewer);
    return {
      from: result.from,
      to: result.to,
      today: result.today,
      rows: projectionRows(result.events),
      totals: monthlyTotals(result.events),
    };
  }

  /**
   * Money still to pay that is overdue or due within `days` days (C5, issue #28).
   * Computed on every read from the same events as the calendar: nothing is
   * stored, so an alert cannot repeat, and a paid line stops alerting at once.
   */
  async deadlineAlerts(householdId: string, days: number, viewer: Viewer, now: Date = new Date()) {
    const household = await this.prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      select: { timezone: true },
    });
    const today = todayIn(household.timezone, now);
    const from = addDays(today, -ALERT_LOOKBACK_DAYS);
    const to = addDays(today, days);
    // The viewer decides which holders' money is listed: an alert never shows a hidden account (ADR-0050).
    const { events } = await this.events(householdId, { from, to }, now, viewer);
    return { today: formatIso(today), days, items: deadlineAlerts(events, formatIso(today), days) };
  }

  private async cardStatements({ householdId, from, to, today, hidden }: Window): Promise<CalendarEvent[]> {
    const statements = await this.prisma.cardStatement.findMany({
      where: {
        card: { householdId, ...visibleCardsWhere(hidden) },
        OR: [{ dueDate: { gte: from, lte: to } }, { closingDate: { gte: from, lte: to } }],
      },
      include: { card: { select: { name: true, accountId: true, account: { select: { holderPersonId: true } } } } },
    });
    return statements.flatMap((s) => {
      const personId = s.card.account.holderPersonId;
      const events: CalendarEvent[] = [];
      if (s.dueDate >= from && s.dueDate <= to && s.totalAmount.greaterThan(0)) {
        const { status, outstanding } = paymentStatus({
          total: s.totalAmount.toString(),
          // Carried credit settles a statement like a payment does.
          paid: statementSettled(s).toString(),
          due: s.dueDate,
          today,
          // Until the cycle closes the amount can still change.
          open: s.closingDate < today ? 'CONFIRMED' : 'FORECAST',
        });
        events.push({
          id: `statement:${s.id}`,
          source: 'CARD_STATEMENT',
          date: formatIso(s.dueDate),
          title: textOrCode('CALENDAR_STATEMENT_TITLE', { card: s.card.name }),
          detail:
            [
              s.closingDate >= today ? textOrCode('CALENDAR_STATEMENT_CYCLE_OPEN') : null,
              s.creditApplied.greaterThan(0)
                ? textOrCode('CALENDAR_STATEMENT_CREDIT_APPLIED', { amount: moneyText(s.creditApplied, s.currency) })
                : null,
            ]
              .filter(Boolean)
              .join(' ') || null,
          status,
          direction: 'OUT',
          amount: money(s.totalAmount),
          outstanding,
          currency: s.currency,
          countsInTotal: true,
          personId,
          accountId: s.card.accountId,
          link: '/cartoes',
        });
      }
      if (s.closingDate >= from && s.closingDate <= to) {
        events.push({
          id: `closing:${s.id}`,
          source: 'CARD_CLOSING',
          date: formatIso(s.closingDate),
          title: textOrCode('CALENDAR_CARD_CLOSING_TITLE', { card: s.card.name }),
          detail: null,
          status: 'INFO',
          direction: 'NONE',
          amount: null,
          outstanding: null,
          currency: s.currency,
          countsInTotal: false,
          personId,
          accountId: s.card.accountId,
          link: '/cartoes',
        });
      }
      return events;
    });
  }

  private async installments({ householdId, from, to, today, hidden }: Window): Promise<CalendarEvent[]> {
    const rows = await this.prisma.installment.findMany({
      where: {
        plan: {
          householdId,
          isCancelled: false,
          ...(hidden.length ? { OR: [{ cardId: null }, { card: visibleCardsWhere(hidden) }] } : {}),
        },
        status: { not: 'CANCELLED' },
        dueDate: { gte: from, lte: to },
      },
      include: {
        plan: {
          select: {
            description: true,
            installmentCount: true,
            card: { select: { accountId: true, account: { select: { holderPersonId: true } } } },
          },
        },
        cardStatement: { select: { totalAmount: true, paidAmount: true, creditApplied: true } },
      },
    });
    return rows.map((i) => {
      const inStatement = i.cardStatement !== null;
      const settled = i.cardStatement !== null && statementOutstanding(i.cardStatement).isZero();
      const status: Status = settled ? 'PAID' : i.dueDate < today ? 'OVERDUE' : 'CONFIRMED';
      return {
        id: `installment:${i.id}`,
        source: 'INSTALLMENT' as const,
        date: formatIso(i.dueDate),
        title: `${i.plan.description} (${i.sequence}/${i.plan.installmentCount})`,
        detail: inStatement ? textOrCode('CALENDAR_INSTALLMENT_IN_STATEMENT') : null,
        status,
        direction: 'OUT' as const,
        amount: money(i.amount),
        outstanding: status === 'PAID' ? '0.000000' : money(i.amount),
        currency: i.currency,
        // The statement already carries it: never a second cash outflow.
        countsInTotal: !inStatement,
        personId: i.plan.card?.account.holderPersonId ?? null,
        accountId: i.plan.card?.accountId ?? null,
        link: '/cartoes',
      };
    });
  }

  private async bills({ householdId, from, to, today }: Window): Promise<CalendarEvent[]> {
    const bills = await this.prisma.bill.findMany({
      where: { householdId, voidedAt: null, dueDate: { gte: from, lte: to } },
      include: {
        provider: { select: { name: true } },
        contract: { select: { name: true, holderPersonId: true, responsiblePersonId: true } },
        payments: activePayments(householdId),
        adjustments: ACTIVE_ADJUSTMENTS,
      },
    });
    return bills.map((bill): CalendarEvent => {
      // `bills.isPaid` is never written: payment is only what linked debits prove.
      const standing = billStanding(
        bill,
        bill.payments.map((p) => p.transaction),
        bill.adjustments,
      );
      const computed = paymentStatus({
        total: standing.billed,
        paid: standing.paid,
        due: bill.dueDate,
        today,
        open: 'CONFIRMED',
      });
      // A negative bill is a credit of the provider: information only. Nothing to
      // pay, nothing received, no income (D17).
      if (toDecimal(bill.totalAmount.toString()).isNegative()) {
        return {
          id: `bill:${bill.id}`,
          source: 'BILL' as const,
          date: formatIso(bill.dueDate),
          title: `${bill.provider.name}${bill.contract ? ` — ${bill.contract.name}` : ''}`,
          detail: textOrCode('CALENDAR_BILL_CREDIT_INFO'),
          status: 'INFO' as const,
          direction: 'NONE' as const,
          amount: money(bill.totalAmount),
          outstanding: null,
          currency: bill.currency,
          countsInTotal: false,
          personId: bill.contract?.responsiblePersonId ?? bill.contract?.holderPersonId ?? null,
          contractId: bill.contractId ?? null,
          link: bill.contract ? '/contratos' : '/servicos',
        };
      }
      // A bill lowered to nothing owes nothing.
      const cleared = toDecimal(standing.reduced).greaterThan(0) && toDecimal(standing.outstanding).isZero();
      const status: Status = cleared ? 'PAID' : computed.status;
      const amountText = (value: string) => `${moneyText(toDecimal(value), bill.currency)}`;
      const detail = [
        toDecimal(standing.pending).greaterThan(0)
          ? textOrCode('CALENDAR_BILL_STANDING_PENDING', { amount: amountText(standing.pending) })
          : null,
        toDecimal(standing.reduced).greaterThan(0) ? textOrCode('CALENDAR_BILL_REDUCED', { amount: amountText(standing.reduced) }) : null,
        toDecimal(standing.reopened).greaterThan(0)
          ? textOrCode('CALENDAR_BILL_REOPENED', { amount: amountText(standing.reopened) })
          : null,
        status === 'OVERDUE' && bill.payments.length === 0 ? textOrCode('CALENDAR_BILL_NO_DEBIT') : null,
      ]
        .filter(Boolean)
        .join(' ');
      return {
        id: `bill:${bill.id}`,
        source: 'BILL' as const,
        date: formatIso(bill.dueDate),
        title: `${bill.provider.name}${bill.contract ? ` — ${bill.contract.name}` : ''}`,
        detail: detail || null,
        status,
        direction: 'OUT' as const,
        amount: standing.billed,
        outstanding: computed.outstanding,
        currency: bill.currency,
        countsInTotal: true,
        personId: bill.contract?.responsiblePersonId ?? bill.contract?.holderPersonId ?? null,
        contractId: bill.contractId ?? null,
        link: bill.contract ? '/contratos' : '/servicos',
      };
    });
  }

  private async recurring({ householdId, from, to, today, hidden }: Window): Promise<CalendarEvent[]> {
    const { schedules: allSchedules, replacedBy } = await loadSchedules(this.prisma, householdId, { from, to, today });
    const schedules = allSchedules.filter((s) => !s.rule.accountId || !hidden.includes(s.rule.accountId));
    const [first, last] = [formatIso(from), formatIso(to)];

    return schedules.flatMap(({ rule, charges, dates }) => {
      const income = rule.category?.type === 'INCOME';

      return dates
        .filter((date) => date >= first && date <= last && !replacedBy.has(chargeKey(rule.id, date)))
        .map((date): CalendarEvent => {
          const charge = charges.get(date);
          const due = new Date(`${date}T00:00:00.000Z`);
          const amount = charge ? charge.expectedAmount : rule.expectedAmount;
          const paid = charge?.status === 'MATCHED' && charge.transaction?.status !== 'CANCELLED';
          const status: Status = paid
            ? 'PAID'
            : charge?.status === 'DISMISSED'
              ? 'CANCELLED'
              : charge?.status === 'MISSING' || due < today
                ? 'OVERDUE'
                : 'FORECAST';
          // What the linked movement paid, which may differ from what was expected (FIN-012).
          const paidLine = paid ? charge.transaction?.postings[0] : undefined;
          const viaCard = rule.account?.kind === 'LIABILITY';
          const viaBenefit = !income && rule.account?.type === 'MEAL_BENEFIT';
          return {
            id: `recurring:${rule.id}:${date}`,
            source: 'RECURRING',
            date,
            title: rule.name,
            detail:
              charge?.status === 'DISMISSED'
                ? charge.dismissReason
                  ? textOrCode('CALENDAR_RECURRING_DISMISSED_WITH_REASON', { reason: charge.dismissReason })
                  : textOrCode('CALENDAR_RECURRING_DISMISSED_NO_REASON')
                : viaCard
                  ? textOrCode('CALENDAR_RECURRING_VIA_CARD')
                  : viaBenefit
                    ? textOrCode('CALENDAR_RECURRING_VIA_BENEFIT')
                    : amount
                      ? null
                      : textOrCode('CALENDAR_RECURRING_VARIABLE_AMOUNT'),
            status,
            direction: income ? 'IN' : 'OUT',
            amount: amount ? money(amount) : null,
            outstanding: paid ? '0.000000' : amount ? money(amount) : null,
            paidAmount: paidLine ? money(paidLine.amount.abs()) : undefined,
            currency: rule.currency,
            countsInTotal: !viaCard && !viaBenefit,
            paidWithBenefit: viaBenefit || undefined,
            personId: rule.responsiblePersonId ?? rule.account?.holderPersonId ?? null,
            categoryId: rule.categoryId ?? null,
            contractId: rule.contractId ?? null,
            accountId: rule.accountId ?? null,
            link: '/recorrencias',
            expectedChargeId: charge && !paid && status !== 'CANCELLED' ? charge.id : undefined,
          };
        });
    });
  }

  private async contracts({ householdId, from, to }: Window): Promise<CalendarEvent[]> {
    const contracts = await this.prisma.contract.findMany({
      where: { householdId, isActive: true },
      include: { provider: { select: { name: true } } },
    });
    return contracts.flatMap((c): CalendarEvent[] => {
      const base = {
        source: 'CONTRACT' as const,
        status: 'INFO' as const,
        direction: 'NONE' as const,
        amount: null,
        outstanding: null,
        currency: c.currency,
        countsInTotal: false,
        personId: c.responsiblePersonId ?? c.holderPersonId,
        contractId: c.id,
        link: '/contratos',
      };
      const dated = (
        [
          ['end', c.endDate, 'CALENDAR_CONTRACT_END_TITLE'],
          ['lockin', c.lockInUntil, 'CALENDAR_CONTRACT_LOCKIN_TITLE'],
          ['promo', c.promoEndsOn, 'CALENDAR_CONTRACT_PROMO_TITLE'],
        ] as const
      )
        .filter(([, date]) => date !== null && date >= from && date <= to)
        .map(([kind, date, label]): CalendarEvent => ({
          ...base,
          id: `contract:${c.id}:${kind}`,
          date: formatIso(date!),
          title: textOrCode(label, { name: c.name }),
          detail: c.provider.name,
        }));
      // Notice: derived from the lock-in end or, failing that, the contract end.
      // The detail names the reference date so it is never taken for another one.
      const notice = noticeDeadline(c);
      const noticeEvents: CalendarEvent[] =
        notice && notice.date >= from && notice.date <= to
          ? [
              {
                ...base,
                id: `contract:${c.id}:notice`,
                date: formatIso(notice.date),
                title: textOrCode('CALENDAR_CONTRACT_NOTICE_TITLE', { name: c.name }),
                detail: textOrCode(
                  notice.basis === 'LOCK_IN' ? 'CALENDAR_CONTRACT_NOTICE_DETAIL_LOCK_IN' : 'CALENDAR_CONTRACT_NOTICE_DETAIL_CONTRACT',
                  { provider: c.provider.name, days: String(c.noticePeriodDays) },
                ),
              },
            ]
          : [];
      return [...dated, ...noticeEvents];
    });
  }

  /**
   * Warranty end dates of the household's products. Informative only: no amount,
   * never in the total to pay. Derived on every read, so editing a warranty moves its event.
   * The title is the product's name alone: the web adds the words, in the person's language (ADR-0064).
   */
  private async warranties({ householdId, from, to }: Window): Promise<CalendarEvent[]> {
    const rows = await this.prisma.warranty.findMany({
      where: { householdId, endDate: { gte: from, lte: to } },
      include: { product: { select: { name: true } } },
    });
    return rows.map((w): CalendarEvent => ({
      id: `warranty:${w.id}:end`,
      source: 'WARRANTY',
      status: 'INFO',
      direction: 'NONE',
      date: formatIso(w.endDate),
      title: w.product.name,
      detail: null,
      amount: null,
      outstanding: null,
      currency: null,
      countsInTotal: false,
      personId: null,
      link: '/garantias',
    }));
  }

  /** Planned benefit card top-ups, only where the user said which day and how much. */
  private async benefitTopUps({ householdId, from, to, today, hidden }: Window): Promise<CalendarEvent[]> {
    const cards = await this.prisma.financialAccount.findMany({
      where: { householdId, type: 'MEAL_BENEFIT', status: 'ACTIVE', ...(hidden.length ? { id: { notIn: hidden } } : {}) },
      select: { id: true, name: true, currency: true, holderPersonId: true, extraIdentifiers: true, createdAt: true },
    });
    const planned = cards.flatMap((card) => {
      const s = (card.extraIdentifiers ?? {}) as { expectedTopUpAmount?: string; expectedTopUpDay?: number };
      return s.expectedTopUpAmount && s.expectedTopUpDay ? [{ ...card, amount: s.expectedTopUpAmount, day: s.expectedTopUpDay }] : [];
    });
    if (planned.length === 0) return [];

    const months: Array<{ year: number; month: number }> = [];
    for (let i = toCivil(from).year * 12 + toCivil(from).month - 1; i <= toCivil(to).year * 12 + toCivil(to).month - 1; i++) {
      months.push({ year: Math.floor(i / 12), month: (i % 12) + 1 });
    }
    const loads = await this.prisma.posting.findMany({
      where: {
        accountId: { in: planned.map((c) => c.id) },
        transaction: {
          householdId,
          kind: 'BENEFIT_LOAD',
          status: COUNTED_STATUS,
          date: { gte: civilDate(toCivil(from).year, toCivil(from).month, 1), lte: addDays(to, 31) },
        },
      },
      select: { accountId: true, amount: true, transaction: { select: { date: true } } },
    });
    const received = new Map<string, string>();
    for (const l of loads) {
      const key = `${l.accountId}:${formatIso(l.transaction.date).slice(0, 7)}`;
      received.set(key, toMoneyString(add(received.get(key) ?? '0', l.amount.toString())));
    }

    return planned.flatMap((card) =>
      months.flatMap(({ year, month }) => {
        const date = resolveDayInMonth(year, month, card.day);
        const key = `${card.id}:${formatIso(date).slice(0, 7)}`;
        const got = received.get(key);
        // No history is invented for months before the card was registered.
        const existed = date >= civilDate(toCivil(card.createdAt).year, toCivil(card.createdAt).month, 1);
        if (date < from || date > to || (!existed && !got)) return [];
        const status: Status =
          got && !toDecimal(card.amount).greaterThan(got) ? 'PAID' : got ? 'PARTIALLY_PAID' : date < today ? 'OVERDUE' : 'FORECAST';
        const left = toDecimal(card.amount).minus(got ?? '0');
        return [
          {
            id: `topup:${key}`,
            source: 'BENEFIT_TOPUP' as const,
            date: formatIso(date),
            title: textOrCode('CALENDAR_BENEFIT_TOPUP_TITLE', { card: card.name }),
            detail: got ? textOrCode('CALENDAR_BENEFIT_TOPUP_RECEIVED', { amount: moneyText(toDecimal(got), card.currency) }) : null,
            status,
            direction: 'IN' as const,
            amount: toMoneyString(card.amount),
            outstanding: toMoneyString(left.isNegative() ? toDecimal('0') : left),
            currency: card.currency,
            countsInTotal: false,
            personId: card.holderPersonId,
            accountId: card.id,
            link: '/beneficios',
          },
        ];
      }),
    );
  }

  private async manual({ householdId, from, to, today }: Window): Promise<CalendarEvent[]> {
    const events = await this.prisma.calendarEvent.findMany({
      // An occurrence can be moved to before the series even starts.
      where: {
        householdId,
        OR: [{ startDate: { lte: to } }, { overrides: { some: { movedTo: { gte: from, lte: to } } } }],
      },
      include: { overrides: true },
    });
    return events.flatMap((e) => {
      return manualOccurrenceDates(e, e.overrides, from, to).flatMap(({ key, date, override: o }): CalendarEvent[] => {
        if (e.isCancelled && !o?.status) return [];
        const status: Status =
          o?.status === 'PAID'
            ? 'PAID'
            : o?.status === 'CANCELLED'
              ? 'CANCELLED'
              : date < today
                ? 'OVERDUE'
                : e.amount && !e.amountIsEstimate
                  ? 'CONFIRMED'
                  : 'FORECAST';
        return [
          {
            id: `manual:${e.id}:${key}`,
            source: 'MANUAL',
            date: formatIso(date),
            title: e.title,
            detail: e.description,
            status,
            direction: 'OUT',
            amount: e.amount ? money(e.amount) : null,
            outstanding: status === 'PAID' ? '0.000000' : e.amount ? money(e.amount) : null,
            currency: e.currency,
            countsInTotal: true,
            personId: e.personId,
            link: '/calendario',
            manual: { eventId: e.id, nominalDate: key, recurring: e.frequency !== null, kind: e.kind },
          },
        ];
      });
    });
  }

  // --- manual events -----------------------------------------------------------

  async getManual(householdId: string, id: string) {
    const e = await this.prisma.calendarEvent.findFirst({ where: { id, householdId } });
    if (!e) throw new NotFoundException({ messageCode: 'CALENDAR_EVENT_NOT_FOUND' });
    return {
      id: e.id,
      title: e.title,
      kind: e.kind,
      description: e.description,
      startDate: formatIso(e.startDate),
      frequency: e.frequency,
      endDate: e.endDate ? formatIso(e.endDate) : null,
      amount: e.amount ? money(e.amount) : null,
      currency: e.currency,
      amountIsEstimate: e.amountIsEstimate,
      personId: e.personId,
      isCancelled: e.isCancelled,
    };
  }

  /** With an idempotency key, a repeated request returns the first event. */
  async createManual(
    householdId: string,
    input: ManualEventInput & { title: string; startDate: Date; idempotencyKey?: string },
    actorId?: string,
  ): Promise<{ id: string; replayed: boolean }> {
    assertManual(input.title, input.startDate, input.endDate ?? null, input.amount ?? null, input.currency ?? null);
    if (input.personId) await assertPerson(this.prisma, householdId, input.personId);
    const replay = async () => {
      if (!input.idempotencyKey) return null;
      const found = await this.prisma.calendarEvent.findFirst({
        where: { householdId, idempotencyKey: input.idempotencyKey },
      });
      if (!found) return null;
      if (found.title !== input.title.trim() || found.startDate.getTime() !== input.startDate.getTime()) {
        throw new ConflictException({ messageCode: 'CALENDAR_FORM_REUSED' });
      }
      return { id: found.id, replayed: true };
    };
    const previous = await replay();
    if (previous) return previous;
    // After the replay: a key recorded before D8 must still find its event.
    if (input.amount) assertCurrencyPrecision(input.amount, input.currency!, 'amount');

    const id = newId();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.calendarEvent.create({
          data: {
            id,
            householdId,
            title: input.title.trim(),
            kind: input.kind ?? 'OTHER',
            description: input.description?.trim() || null,
            startDate: input.startDate,
            frequency: input.frequency ?? null,
            endDate: input.endDate ?? null,
            amount: input.amount ? new Prisma.Decimal(input.amount) : null,
            currency: input.amount ? input.currency!.toUpperCase() : null,
            amountIsEstimate: input.amountIsEstimate ?? true,
            personId: input.personId ?? null,
            idempotencyKey: input.idempotencyKey,
          },
        });
        await this.audit(tx, householdId, 'calendar.event_created', id, actorId);
      });
    } catch (error) {
      const winner = await replay();
      if (winner) return winner;
      throw error;
    }
    return { id, replayed: false };
  }

  async updateManual(householdId: string, id: string, input: ManualEventInput, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.calendar_events WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const current = await tx.calendarEvent.findFirst({ where: { id, householdId }, include: { overrides: true } });
      if (!current) throw new NotFoundException({ messageCode: 'CALENDAR_EVENT_NOT_FOUND' });

      const startDate = input.startDate ?? current.startDate;
      const frequency = input.frequency === undefined ? current.frequency : input.frequency;
      const scheduleChanged = startDate.getTime() !== current.startDate.getTime() || frequency !== current.frequency;
      // Marked occurrences are identified by their nominal date: moving the
      // schedule under them would orphan that history.
      // Only overrides that carry a status or a move count; an empty one is not a reason (FIN-34).
      if (scheduleChanged && current.overrides.some((o) => o.status !== null || o.movedTo !== null)) {
        throw new BadRequestException({ messageCode: 'CALENDAR_EVENT_HAS_OVERRIDES' });
      }
      const amount = input.amount === undefined ? (current.amount?.toString() ?? null) : input.amount;
      const currency = input.currency === undefined ? current.currency : input.currency;
      assertManual(
        input.title ?? current.title,
        startDate,
        input.endDate === undefined ? current.endDate : input.endDate,
        amount,
        amount ? currency : null,
      );
      if (amount) {
        // Only in its own currency is the stored value the same amount.
        assertCurrencyPrecision(amount, currency!, 'amount', currency === current.currency ? current.amount?.toString() : undefined);
      }
      if (input.personId) await assertPerson(tx, householdId, input.personId, current.personId);

      await tx.calendarEvent.update({
        where: { id },
        data: {
          title: input.title?.trim(),
          kind: input.kind,
          description: input.description === undefined ? undefined : input.description?.trim() || null,
          startDate,
          frequency,
          endDate: input.endDate,
          amount: amount ? new Prisma.Decimal(amount) : null,
          currency: amount ? currency!.toUpperCase() : null,
          amountIsEstimate: input.amountIsEstimate,
          personId: input.personId,
          isCancelled: input.isCancelled,
        },
      });
      await this.audit(tx, householdId, 'calendar.event_updated', id, actorId);
      return { id };
    });
  }

  /**
   * Removes a manual event that has no paid occurrence (#281). With one it
   * refuses, and the series can be ended instead. Its occurrence marks go with
   * it; no transaction, charge or balance is touched.
   */
  async deleteManual(householdId: string, id: string, actorId?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.calendar_events WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const event = await tx.calendarEvent.findFirst({
        where: { id, householdId },
        include: { overrides: { select: { status: true } } },
      });
      if (!event) throw new NotFoundException({ messageCode: 'CALENDAR_EVENT_NOT_FOUND' });
      if (event.overrides.some((o) => o.status === 'PAID')) {
        throw new ConflictException({ messageCode: 'CALENDAR_EVENT_HAS_PAID_OCCURRENCES' });
      }
      await tx.calendarEvent.delete({ where: { id } });
      await this.audit(tx, householdId, 'calendar.event_deleted', id, actorId);
    });
  }

  /**
   * Ends a manual series at today's household date: no occurrence after today
   * remains, and the past stays (ADR-0033, item 6). A series that starts after
   * today has nothing to end, so it is refused.
   */
  async endSeries(householdId: string, id: string, now: Date = new Date(), actorId?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.calendar_events WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const event = await tx.calendarEvent.findFirst({
        where: { id, householdId },
        include: { household: { select: { timezone: true } } },
      });
      if (!event) throw new NotFoundException({ messageCode: 'CALENDAR_EVENT_NOT_FOUND' });
      const today = todayIn(event.household.timezone, now);
      if (event.startDate > today) {
        throw new BadRequestException({ messageCode: 'CALENDAR_SERIES_STARTS_AFTER_TODAY' });
      }
      // Never extends a series that already ends earlier.
      const endDate = event.endDate && event.endDate < today ? event.endDate : today;
      if (event.endDate?.getTime() === endDate.getTime()) return;
      await tx.calendarEvent.update({ where: { id }, data: { endDate } });
      await this.audit(
        tx,
        householdId,
        'calendar.series_ended',
        id,
        actorId,
        textOrCode('CALENDAR_SERIES_ENDED_UNTIL', { date: formatIso(endDate) }),
      );
    });
  }

  /**
   * Marks, moves or restores ONE occurrence. Idempotent: the same request twice
   * leaves the same state. Marking as paid records no expense.
   */
  async setOccurrence(
    householdId: string,
    id: string,
    nominalDate: Date,
    input: { status?: 'PAID' | 'CANCELLED' | null; movedTo?: Date | null },
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.calendar_events WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const event = await tx.calendarEvent.findFirst({ where: { id, householdId } });
      if (!event) throw new NotFoundException({ messageCode: 'CALENDAR_EVENT_NOT_FOUND' });
      const exists =
        occurrences({
          start: event.startDate,
          repeat: event.frequency as Repeat | null,
          until: event.endDate,
          from: nominalDate,
          to: nominalDate,
        }).length === 1;
      if (!exists) throw new NotFoundException({ messageCode: 'CALENDAR_NO_OCCURRENCE_ON_DATE' });

      const previous = await tx.calendarEventOverride.findUnique({
        where: { eventId_nominalDate: { eventId: id, nominalDate } },
      });
      const status = input.status === undefined ? (previous?.status ?? null) : input.status;
      const movedTo = input.movedTo === undefined ? (previous?.movedTo ?? null) : input.movedTo;
      // Back to open with no move: no override at all. An empty one would block changing the series
      // for good (senior review, 01b FIN-34).
      const empty = status === null && movedTo === null;
      if (empty) {
        if (previous) await tx.calendarEventOverride.delete({ where: { id: previous.id } });
      } else {
        await tx.calendarEventOverride.upsert({
          where: { eventId_nominalDate: { eventId: id, nominalDate } },
          create: { id: newId(), eventId: id, nominalDate, status, movedTo },
          update: { status, movedTo },
        });
      }
      if (previous ? previous.status !== status || previous.movedTo?.getTime() !== movedTo?.getTime() : !empty) {
        await this.audit(
          tx,
          householdId,
          'calendar.occurrence_changed',
          id,
          actorId,
          `${formatIso(nominalDate)}: ${status ?? 'open'}${movedTo ? ` → ${formatIso(movedTo)}` : ''}`,
        );
      }
      return { id };
    });
  }

  private audit(tx: Prisma.TransactionClient, householdId: string, action: string, entityId: string, actorId?: string, reason?: string) {
    return tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action,
        entityType: 'CalendarEvent',
        entityId,
        reason,
      },
    });
  }
}

interface Window {
  householdId: string;
  /** Accounts the viewer cannot see (ADR-0050). */
  hidden: string[];
  from: Date;
  to: Date;
  today: Date;
}

function assertManual(title: string, start: Date, end: Date | null, amount: string | null, currency: string | null) {
  if (!title.trim()) throw new BadRequestException({ messageCode: 'CALENDAR_TITLE_REQUIRED' });
  if (end && end < start) throw new BadRequestException({ messageCode: 'CALENDAR_END_BEFORE_START' });
  if (amount !== null) {
    if (!toDecimal(amount).greaterThan(0)) throw new BadRequestException({ messageCode: 'CALENDAR_AMOUNT_NOT_POSITIVE' });
    if (!currency) throw new BadRequestException({ messageCode: 'CALENDAR_AMOUNT_CURRENCY_REQUIRED' });
  }
}
