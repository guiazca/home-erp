import { householdToday } from '../../../shared/household-today';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Contract } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { formatIso, parseIso } from '../../../shared/dates';
import { toDecimal, toMoneyString } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { textOrCode } from '../../../shared/error-catalog';
import { assertPerson } from '../../../platform/people/assert-person';
import { AUDIT_RULE, expectedPrice } from './three-level-audit';
import { toTerms } from './contract-terms';
import { lockInMonthsOf, resolveLockInUntil } from './lock-in';
import { ContractAuditService } from './contract-audit.service';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

export interface ContractInput {
  providerId?: string;
  name?: string;
  customerRef?: string | null;
  contractedAmount?: string | null;
  priceType?: 'FIXED' | 'VARIABLE';
  categoryId?: string | null;
  holderPersonId?: string | null;
  responsiblePersonId?: string | null;
  discountAmount?: string | null;
  toleranceAmount?: string;
  currency?: string;
  frequency?: string;
  startDate?: string;
  endDate?: string | null;
  lockInUntil?: string | null;
  /** Duration from the start date (see lock-in.ts); with lockInUntil it is refused. */
  lockInMonths?: number | null;
  promoEndsOn?: string | null;
  autoRenew?: boolean;
  noticePeriodDays?: number | null;
  isActive?: boolean;
  notes?: string | null;
  documentUrl?: string | null;
  /** From when changed price terms apply (D13); default today. */
  priceEffectiveFrom?: string;
  /** Accepts that a past date re-compares periods already seen. */
  confirmPastPrice?: boolean;
}

const priceOfContract = (c: Pick<Contract, 'priceType' | 'contractedAmount' | 'discountAmount' | 'promoEndsOn' | 'toleranceAmount'>) => ({
  priceType: c.priceType,
  contractedAmount: c.contractedAmount,
  discountAmount: c.discountAmount,
  discountEndsOn: c.promoEndsOn,
  toleranceAmount: c.toleranceAmount,
});

const samePrice = (a: ReturnType<typeof priceOfContract>, b: ReturnType<typeof priceOfContract>) =>
  (Object.keys(a) as Array<keyof typeof a>).every(
    (key) =>
      String(a[key] instanceof Date ? a[key].toISOString() : a[key]) ===
      String(b[key] instanceof Date ? (b[key] as Date).toISOString() : b[key]),
  );

const DATE_FIELDS = ['startDate', 'endDate', 'lockInUntil', 'promoEndsOn'] as const;

/** Mask a customer reference so the full value never leaves the API (sensitive data). */
export function maskCustomerRef(ref: string | null): string | null {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (trimmed.length <= 4) return '****';
  return `****${trimmed.slice(-4)}`;
}

/** The end of a contract cannot precede its start. Dates are ISO yyyy-mm-dd strings. */
export function assertDateOrder(startDate: string, endDate?: string | null): void {
  if (endDate && endDate < startDate) {
    throw new BadRequestException({ messageCode: 'CONTRACT_END_BEFORE_START' });
  }
}

/**
 * Senior review 01b FIN-77: a lock-in or a promotion that ends before the contract starts is refused,
 * as an end before the start already is. The end of the lock-in is kept when the start moves.
 */
export function assertDatesAfterStart(startDate: string, lockInUntil?: string | null, promoEndsOn?: string | null): void {
  if (lockInUntil && lockInUntil < startDate) throw new BadRequestException({ messageCode: 'CONTRACT_LOCK_IN_BEFORE_START' });
  if (promoEndsOn && promoEndsOn < startDate) throw new BadRequestException({ messageCode: 'CONTRACT_PROMO_BEFORE_START' });
}

/** A discount is a positive part of a known contracted price. */
export function assertDiscount(contracted: string | null, discount: string | null): void {
  if (discount === null) return;
  if (!toDecimal(discount).greaterThan(0)) {
    throw new BadRequestException({ messageCode: 'CONTRACT_DISCOUNT_NOT_POSITIVE' });
  }
  if (contracted === null || toDecimal(discount).greaterThan(contracted)) {
    throw new BadRequestException({ messageCode: 'CONTRACT_DISCOUNT_NEEDS_AMOUNT' });
  }
}

/** The dates and the discount as they will be once `input` is applied to `current`. */
function assertCoherent(current: Contract, input: ContractInput): void {
  for (const [field, value] of [
    ['contractedAmount', input.contractedAmount],
    ['discountAmount', input.discountAmount],
    ['toleranceAmount', input.toleranceAmount],
  ] as const) {
    // The currency the contract ends up with, when this request changes it too.
    if (value) assertCurrencyPrecision(value, input.currency?.toUpperCase() ?? current.currency, field);
  }
  const start = input.startDate ?? formatIso(current.startDate);
  const end = input.endDate === undefined ? (current.endDate ? formatIso(current.endDate) : null) : input.endDate;
  assertDateOrder(start, end);
  const resolvedLockIn = resolveLockInUntil(input, start);
  assertDatesAfterStart(
    start,
    resolvedLockIn === undefined ? (current.lockInUntil ? formatIso(current.lockInUntil) : null) : resolvedLockIn,
    input.promoEndsOn === undefined ? (current.promoEndsOn ? formatIso(current.promoEndsOn) : null) : input.promoEndsOn,
  );
  const stored = (v: { toString(): string } | null | undefined) => (v ? v.toString() : null);
  assertDiscount(
    input.contractedAmount === undefined ? stored(current.contractedAmount) : input.contractedAmount || null,
    input.discountAmount === undefined ? stored(current.discountAmount) : input.discountAmount || null,
  );
}

/** Fields whose previous and new values are kept in the audit trail (never customerRef or notes). */
const TRACKED = [
  'name',
  'providerId',
  'categoryId',
  'holderPersonId',
  'responsiblePersonId',
  'priceType',
  'contractedAmount',
  'discountAmount',
  'toleranceAmount',
  'currency',
  'frequency',
  'startDate',
  'endDate',
  'lockInUntil',
  'promoEndsOn',
  'autoRenew',
  'noticePeriodDays',
  'isActive',
] as const;

export function display(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (value instanceof Date) return formatIso(value);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Prisma.Decimal.isDecimal(value)) return toMoneyString(value.toString());
  // Not a value a contract stores: shown as JSON rather than failing the whole change.
  return JSON.stringify(value);
}

/** Household contracts (contracted amount = level 1 of the three-level audit). Everything is scoped by householdId. */
@Injectable()
export class ContractsService {
  private readonly logger = new Logger(ContractsService.name);

  /** Only re-judges alerts; it never edits a bill or an amount. */
  private readonly audit: ContractAuditService;

  constructor(private readonly prisma: PrismaService) {
    this.audit = new ContractAuditService(prisma);
  }

  async list(householdId: string) {
    const contracts = await this.prisma.contract.findMany({
      where: { householdId },
      include: {
        provider: { select: { id: true, name: true, serviceType: true } },
        category: { select: { id: true, name: true } },
        _count: { select: { bills: true } },
        priceVersions: { orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    const today = formatIso(await householdToday(this.prisma, householdId));
    return contracts.map((c) => ({
      priceType: c.priceType,
      category: c.category,
      holderPersonId: c.holderPersonId,
      responsiblePersonId: c.responsiblePersonId,
      discountAmount: c.discountAmount ? toMoneyString(c.discountAmount.toString()) : null,
      toleranceAmount: toMoneyString(c.toleranceAmount.toString()),
      /** What a charge dated today should be; null when there is nothing to expect. */
      expectedToday: expectedPrice(toTerms({ ...c, priceVersions: c.priceVersions.filter((v) => !v.supersededAt) }, today), today).amount,
      /** Every set of price terms, from the date it applies; superseded ones are corrections. */
      priceHistory: c.priceVersions.map((v) => ({
        effectiveFrom: formatIso(v.effectiveFrom),
        priceType: v.priceType,
        contractedAmount: v.contractedAmount ? toMoneyString(v.contractedAmount.toString()) : null,
        discountAmount: v.discountAmount ? toMoneyString(v.discountAmount.toString()) : null,
        discountEndsOn: v.discountEndsOn ? formatIso(v.discountEndsOn) : null,
        toleranceAmount: toMoneyString(v.toleranceAmount.toString()),
        superseded: v.supersededAt !== null,
      })),
      billCount: c._count.bills,
      id: c.id,
      name: c.name,
      provider: c.provider,
      customerRef: maskCustomerRef(c.customerRef),
      contractedAmount: c.contractedAmount ? toMoneyString(c.contractedAmount.toString()) : null,
      currency: c.currency,
      frequency: c.frequency,
      startDate: formatIso(c.startDate),
      endDate: c.endDate ? formatIso(c.endDate) : null,
      lockInUntil: c.lockInUntil ? formatIso(c.lockInUntil) : null,
      lockInMonths: c.lockInUntil ? lockInMonthsOf(formatIso(c.startDate), formatIso(c.lockInUntil)) : null,
      promoEndsOn: c.promoEndsOn ? formatIso(c.promoEndsOn) : null,
      autoRenew: c.autoRenew,
      noticePeriodDays: c.noticePeriodDays,
      isActive: c.isActive,
      notes: c.notes,
      documentUrl: c.documentUrl,
    }));
  }

  async create(
    householdId: string,
    input: ContractInput & { providerId: string; name: string; startDate: string; currency: string },
    actorId?: string,
  ) {
    assertDateOrder(input.startDate, input.endDate);
    assertDiscount(input.contractedAmount || null, input.discountAmount || null);
    // A person types these amounts: never more decimals than the currency has (D8, FIN-37).
    const cur = input.currency.toUpperCase();
    if (input.contractedAmount) assertCurrencyPrecision(input.contractedAmount, cur, 'contractedAmount');
    if (input.discountAmount) assertCurrencyPrecision(input.discountAmount, cur, 'discountAmount');
    if (input.toleranceAmount) assertCurrencyPrecision(input.toleranceAmount, cur, 'toleranceAmount');
    const lockInUntil = resolveLockInUntil(input, input.startDate);
    assertDatesAfterStart(input.startDate, lockInUntil, input.promoEndsOn);
    await this.assertProvider(householdId, input.providerId);
    if (input.categoryId) await this.assertCategory(householdId, input.categoryId);
    for (const personId of [input.holderPersonId, input.responsiblePersonId]) {
      if (personId) await assertPerson(this.prisma, householdId, personId);
    }
    const id = newId();
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.contract.create({
        data: {
          id,
          householdId,
          providerId: input.providerId,
          name: input.name.trim(),
          customerRef: input.customerRef?.trim() || null,
          contractedAmount: input.contractedAmount ? toMoneyString(input.contractedAmount) : null,
          priceType: input.priceType ?? 'FIXED',
          categoryId: input.categoryId || null,
          holderPersonId: input.holderPersonId || null,
          responsiblePersonId: input.responsiblePersonId || null,
          discountAmount: input.discountAmount ? toMoneyString(input.discountAmount) : null,
          toleranceAmount: toMoneyString(input.toleranceAmount ?? '0'),
          currency: input.currency.toUpperCase(),
          ...(input.frequency ? { frequency: input.frequency as never } : {}),
          startDate: parseIso(input.startDate),
          endDate: input.endDate ? parseIso(input.endDate) : null,
          lockInUntil: lockInUntil ? parseIso(lockInUntil) : null,
          promoEndsOn: input.promoEndsOn ? parseIso(input.promoEndsOn) : null,
          autoRenew: input.autoRenew ?? false,
          noticePeriodDays: input.noticePeriodDays ?? null,
          notes: input.notes?.trim() || null,
          documentUrl: input.documentUrl?.trim() || null,
        },
      });
      await tx.contractPriceVersion.create({
        data: { id: newId(), householdId, contractId: id, effectiveFrom: created.startDate, ...priceOfContract(created) },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'contract.created',
          entityType: 'Contract',
          entityId: id,
          changedFields: ['name', 'providerId', 'contractedAmount'],
          changes: auditChanges(null, created, [
            'name',
            'providerId',
            'contractedAmount',
            'discountAmount',
            'currency',
            'frequency',
            'startDate',
            'endDate',
          ]),
        },
      });
    });
    return { id };
  }

  async update(householdId: string, id: string, input: ContractInput, actorId?: string) {
    const existing = await this.prisma.contract.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException({ messageCode: 'CONTRACT_NOT_FOUND' });
    if (input.providerId && input.providerId !== existing.providerId) {
      await this.assertProvider(householdId, input.providerId);
    }
    if (input.categoryId) await this.assertCategory(householdId, input.categoryId);
    for (const field of ['holderPersonId', 'responsiblePersonId'] as const) {
      const personId = input[field];
      if (personId) await assertPerson(this.prisma, householdId, personId, existing[field]);
    }
    const lockInUntil = resolveLockInUntil(input, input.startDate ?? formatIso(existing.startDate));
    const movesBase =
      (input.providerId !== undefined && input.providerId !== existing.providerId) ||
      (input.currency !== undefined && input.currency.toUpperCase() !== existing.currency);

    const data: Record<string, unknown> = {};
    if (input.providerId !== undefined) data.providerId = input.providerId;
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.customerRef !== undefined) data.customerRef = input.customerRef?.trim() || null;
    if (input.contractedAmount !== undefined) {
      data.contractedAmount = input.contractedAmount ? toMoneyString(input.contractedAmount) : null;
    }
    if (input.priceType !== undefined) data.priceType = input.priceType;
    if (input.categoryId !== undefined) data.categoryId = input.categoryId || null;
    if (input.holderPersonId !== undefined) data.holderPersonId = input.holderPersonId || null;
    if (input.responsiblePersonId !== undefined) data.responsiblePersonId = input.responsiblePersonId || null;
    if (input.discountAmount !== undefined) {
      data.discountAmount = input.discountAmount ? toMoneyString(input.discountAmount) : null;
    }
    if (input.toleranceAmount !== undefined) data.toleranceAmount = toMoneyString(input.toleranceAmount);
    if (input.currency !== undefined) data.currency = input.currency.toUpperCase();
    if (input.frequency !== undefined) data.frequency = input.frequency;
    for (const field of DATE_FIELDS) {
      const value = field === 'lockInUntil' ? lockInUntil : input[field];
      if (value !== undefined) data[field] = value ? parseIso(value) : null;
    }
    if (input.autoRenew !== undefined) data.autoRenew = input.autoRenew;
    if (input.noticePeriodDays !== undefined) data.noticePeriodDays = input.noticePeriodDays;
    if (input.isActive !== undefined) data.isActive = input.isActive;
    if (input.notes !== undefined) data.notes = input.notes?.trim() || null;
    if (input.documentUrl !== undefined) data.documentUrl = input.documentUrl?.trim() || null;

    const priceFrom = await this.prisma.$transaction(async (tx) => {
      if (movesBase) {
        // Counted under the row lock, so a first bill being written is seen.
        await tx.$queryRaw`SELECT id FROM finance.contracts WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
        const linked =
          (await tx.bill.count({ where: { householdId, contractId: id } })) +
          (await tx.recurringRule.count({ where: { householdId, contractId: id } }));
        if (linked > 0) {
          throw new BadRequestException({ messageCode: 'CONTRACT_PROVIDER_CURRENCY_LOCKED' });
        }
      }
      // Locked first: two changes of price cannot both supersede the same version.
      await tx.$queryRaw`SELECT id FROM finance.contracts WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const before = await tx.contract.findFirstOrThrow({ where: { id, householdId } });
      // Judged against the row as locked (CON-006): a partial change running at the
      // same time cannot combine with this one into an impossible contract.
      assertCoherent(before, input);
      const after = await tx.contract.update({ where: { id }, data });
      const priceFrom = await this.recordPrice(tx, householdId, before, after, input, actorId);
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'contract.updated',
          entityType: 'Contract',
          entityId: id,
          changedFields: Object.keys(data),
          changes: auditChanges(before, data, Object.keys(data)),
          // Previous → new, so a later price dispute can be reconstructed.
          reason:
            TRACKED.filter((f) => f in data)
              .map((f) => [f, display((before as Record<string, unknown>)[f]), display(data[f])] as const)
              .filter(([, before, after]) => before !== after)
              .map(([f, before, after]) => `${f}: ${before} → ${after}`)
              .concat(priceFrom ? [textOrCode('CONTRACT_PRICE_VALID_FROM', { date: priceFrom })] : [])
              .join('; ') || undefined,
        },
      });
      return priceFrom;
    });
    // The change is committed: from here on, a failure is logged and never fails the request.
    try {
      const from = priceFrom ?? (await this.repeatedPriceDate(householdId, id, input));
      if (from) await this.reauditFrom(householdId, id, from);
    } catch (error) {
      this.logReauditFailure(error, { contractId: id });
    }
  }

  /**
   * Sending the same confirmed, dated change again starts no new version, but
   * judges the alerts again, so what failed the first time is retried.
   */
  private async repeatedPriceDate(householdId: string, contractId: string, input: ContractInput): Promise<string | null> {
    if (!input.priceEffectiveFrom || !input.confirmPastPrice) return null;
    const latest = await this.prisma.contractPriceVersion.findFirst({
      where: { householdId, contractId, supersededAt: null },
      orderBy: { effectiveFrom: 'desc' },
    });
    return latest && formatIso(latest.effectiveFrom) === input.priceEffectiveFrom ? input.priceEffectiveFrom : null;
  }

  /** Ids, error class and code only: the message may carry names or amounts. */
  private logReauditFailure(error: unknown, subject: Record<string, string>): void {
    const { name, code } = error as Error & { code?: string };
    this.logger.error(JSON.stringify({ msg: 'contract_reaudit_failed', ...subject, error: name, code }));
  }

  /**
   * A price valid from a past date changes what those periods are compared with:
   * their alerts are judged again, like "run checks" does, whatever their age
   * (DOM-015). Before the first live version, the first one applies.
   */
  private async reauditFrom(householdId: string, contractId: string, from: string): Promise<void> {
    if (from >= formatIso(await householdToday(this.prisma, householdId))) return;
    const earlier = await this.prisma.contractPriceVersion.count({
      where: { householdId, contractId, supersededAt: null, effectiveFrom: { lt: parseIso(from) } },
    });
    const bills = await this.prisma.bill.findMany({
      where: { householdId, contractId, voidedAt: null, ...(earlier > 0 ? { periodEnd: { gte: parseIso(from) } } : {}) },
      select: { id: true },
      orderBy: { periodEnd: 'asc' },
    });
    // One transaction each: one that fails must not leave the others unjudged.
    for (const bill of bills) {
      try {
        await this.audit.auditBill(householdId, bill.id, true);
      } catch (error) {
        this.logReauditFailure(error, { contractId, billId: bill.id });
      }
    }
    // Alerts on a debit without a bill, judged against this contract at the debit's date.
    const raised = await this.prisma.discrepancy.findMany({
      where: { householdId, detectedByRule: AUDIT_RULE, billId: null, evidence: { path: ['contractId'], equals: contractId } },
      select: { evidence: true },
    });
    const debits = new Set(
      raised
        .map((d) => d.evidence as { transactionId: string; debitDate: string })
        .filter((e) => earlier === 0 || e.debitDate >= from)
        .map((e) => e.transactionId),
    );
    for (const transactionId of debits) {
      try {
        await this.audit.auditDebit(householdId, contractId, transactionId, true);
      } catch (error) {
        // Cancelled or since linked to a bill: that path closes its own alerts.
        if (!(error instanceof BadRequestException || error instanceof NotFoundException)) {
          this.logReauditFailure(error, { contractId, transactionId });
        }
      }
    }
  }

  /**
   * A change of price terms starts a new dated version (D13): past periods keep
   * being compared with what applied to them. By default it applies from today.
   * A date in the past re-compares periods already seen, so it must be confirmed;
   * a date before the latest version is refused. The same date as the latest one
   * corrects it, keeping the replaced version. Returns the date, if any.
   */
  private async recordPrice(
    tx: Prisma.TransactionClient,
    householdId: string,
    before: Contract,
    after: Contract,
    input: ContractInput,
    actorId?: string,
  ): Promise<string | null> {
    const next = priceOfContract(after);
    if (samePrice(priceOfContract(before), next)) return null;
    const latest = await tx.contractPriceVersion.findFirst({
      where: { contractId: after.id, householdId, supersededAt: null },
      orderBy: { effectiveFrom: 'desc' },
    });
    const today = formatIso(await householdToday(tx, householdId));
    const start = formatIso(after.startDate);
    const from = input.priceEffectiveFrom ?? (today > start ? today : start);
    const previous = latest ? formatIso(latest.effectiveFrom) : null;
    if (from < start && from !== previous) {
      throw new BadRequestException({ messageCode: 'CONTRACT_PRICE_BEFORE_START', messageParams: { start } });
    }
    if (previous && from < previous) {
      throw new BadRequestException({ messageCode: 'CONTRACT_PRICE_OVERLAP', messageParams: { previous } });
    }
    if (from < today && !input.confirmPastPrice) {
      throw new BadRequestException({ messageCode: 'CONTRACT_PRICE_NEEDS_CONFIRMATION', messageParams: { from } });
    }
    if (latest && from === previous) {
      await tx.contractPriceVersion.update({ where: { id: latest.id }, data: { supersededAt: new Date() } });
    }
    await tx.contractPriceVersion.create({
      data: { id: newId(), householdId, contractId: after.id, effectiveFrom: parseIso(from), ...next, createdById: actorId },
    });
    return from;
  }

  /** Audit trail of one contract, newest first, one page at a time (DE-12). */
  async history(householdId: string, id: string, filters: { limit?: number; cursor?: string } = {}) {
    const found = await this.prisma.contract.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_NOT_FOUND' });
    const limit = pageSize(filters.limit);
    const where = { householdId, entityType: 'Contract', entityId: id };
    // The cursor only marks a position: it must be an event of this contract and household.
    if (filters.cursor) {
      const owned = await this.prisma.auditEvent.findFirst({ where: { ...where, id: filters.cursor }, select: { id: true } });
      if (!owned) return { items: [], nextCursor: null };
    }
    const events = await this.prisma.auditEvent.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      ...cursorTake(limit, filters.cursor),
    });
    const page = toCursorPage(events, limit);
    return {
      items: page.items.map((e) => ({ action: e.action, occurredAt: e.occurredAt.toISOString(), changes: e.reason })),
      nextCursor: page.nextCursor,
    };
  }

  /** The provider must belong to the same household and be active. */
  private async assertProvider(householdId: string, providerId: string): Promise<void> {
    const found = await this.prisma.provider.findFirst({
      where: { id: providerId, householdId },
      select: { isActive: true },
    });
    if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_PROVIDER_NOT_FOUND' });
    if (found.isActive === false) {
      throw new BadRequestException({ messageCode: 'CONTRACT_PROVIDER_ARCHIVED' });
    }
  }

  private async assertCategory(householdId: string, categoryId: string): Promise<void> {
    const found = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { type: true },
    });
    if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_CATEGORY_NOT_FOUND' });
    if (found.type !== 'EXPENSE') {
      throw new BadRequestException({ messageCode: 'CONTRACT_ONE_EXPENSE_CATEGORY' });
    }
  }
}
