import { householdToday } from '../shared/household-today';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { formatIso, parseIso } from '../shared/dates';
import { toDecimal, toMoneyString } from '../shared/money';
import { assertPerson } from '../people/assert-person';
import { expectedPrice } from './three-level-audit';
import { toTerms } from './contract-terms';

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
  promoEndsOn?: string | null;
  autoRenew?: boolean;
  noticePeriodDays?: number | null;
  isActive?: boolean;
  notes?: string | null;
}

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
    throw new BadRequestException('A data de fim não pode ser anterior à data de início.');
  }
}

/** A discount is a positive part of a known contracted price. */
export function assertDiscount(contracted: string | null, discount: string | null): void {
  if (discount === null) return;
  if (!toDecimal(discount).greaterThan(0)) {
    throw new BadRequestException('O desconto tem de ser maior do que zero.');
  }
  if (contracted === null || toDecimal(discount).greaterThan(contracted)) {
    throw new BadRequestException('O desconto exige um valor contratado igual ou superior a ele.');
  }
}

/** Fields whose previous and new values are kept in the audit trail (never customerRef or notes). */
const TRACKED = [
  'name', 'providerId', 'categoryId', 'holderPersonId', 'responsiblePersonId', 'priceType', 'contractedAmount', 'discountAmount', 'toleranceAmount',
  'currency', 'frequency', 'startDate', 'endDate', 'lockInUntil', 'promoEndsOn', 'autoRenew', 'noticePeriodDays', 'isActive',
] as const;

function display(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (value instanceof Date) return formatIso(value);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  // What is left is a stored decimal.
  return toMoneyString((value as { toFixed: () => string }).toFixed());
}

/** Household contracts (contracted amount = level 1 of the three-level audit). Everything is scoped by householdId. */
@Injectable()
export class ContractsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string) {
    const contracts = await this.prisma.contract.findMany({
      where: { householdId },
      include: {
        provider: { select: { id: true, name: true, serviceType: true } },
        category: { select: { id: true, name: true } },
        _count: { select: { bills: true } },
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
      expectedToday: expectedPrice(toTerms(c), today).amount,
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
      promoEndsOn: c.promoEndsOn ? formatIso(c.promoEndsOn) : null,
      autoRenew: c.autoRenew,
      noticePeriodDays: c.noticePeriodDays,
      isActive: c.isActive,
      notes: c.notes,
    }));
  }

  async create(householdId: string, input: ContractInput & { providerId: string; name: string; startDate: string; currency: string }) {
    assertDateOrder(input.startDate, input.endDate);
    assertDiscount(input.contractedAmount || null, input.discountAmount || null);
    await this.assertProvider(householdId, input.providerId);
    if (input.categoryId) await this.assertCategory(householdId, input.categoryId);
    for (const personId of [input.holderPersonId, input.responsiblePersonId]) {
      if (personId) await assertPerson(this.prisma, householdId, personId);
    }
    const id = newId();
    await this.prisma.$transaction(async (tx) => {
      await tx.contract.create({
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
          lockInUntil: input.lockInUntil ? parseIso(input.lockInUntil) : null,
          promoEndsOn: input.promoEndsOn ? parseIso(input.promoEndsOn) : null,
          autoRenew: input.autoRenew ?? false,
          noticePeriodDays: input.noticePeriodDays ?? null,
          notes: input.notes?.trim() || null,
        },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'contract.created',
          entityType: 'Contract',
          entityId: id,
          changedFields: ['name', 'providerId', 'contractedAmount'],
        },
      });
    });
    return { id };
  }

  async update(householdId: string, id: string, input: ContractInput) {
    const existing = await this.prisma.contract.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException('Contrato não encontrado.');
    const start = input.startDate ?? formatIso(existing.startDate);
    const end = input.endDate === undefined ? (existing.endDate ? formatIso(existing.endDate) : null) : input.endDate;
    assertDateOrder(start, end);
    if (input.providerId && input.providerId !== existing.providerId) {
      await this.assertProvider(householdId, input.providerId);
    }
    if (input.categoryId) await this.assertCategory(householdId, input.categoryId);
    for (const field of ['holderPersonId', 'responsiblePersonId'] as const) {
      const personId = input[field];
      if (personId) await assertPerson(this.prisma, householdId, personId, existing[field]);
    }
    const stored = (v: { toString(): string } | null | undefined) => (v ? v.toString() : null);
    assertDiscount(
      input.contractedAmount === undefined ? stored(existing.contractedAmount) : input.contractedAmount || null,
      input.discountAmount === undefined ? stored(existing.discountAmount) : input.discountAmount || null,
    );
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
      const value = input[field];
      if (value !== undefined) data[field] = value ? parseIso(value) : null;
    }
    if (input.autoRenew !== undefined) data.autoRenew = input.autoRenew;
    if (input.noticePeriodDays !== undefined) data.noticePeriodDays = input.noticePeriodDays;
    if (input.isActive !== undefined) data.isActive = input.isActive;
    if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

    await this.prisma.$transaction(async (tx) => {
      if (movesBase) {
        // Counted under the row lock, so a first bill being written is seen.
        await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
        const linked =
          (await tx.bill.count({ where: { householdId, contractId: id } })) +
          (await tx.recurringRule.count({ where: { householdId, contractId: id } }));
        if (linked > 0) {
          throw new BadRequestException(
            'O fornecedor e a moeda não se alteram num contrato com faturas ou recorrências. Termine-o e crie outro.',
          );
        }
      }
      await tx.contract.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'contract.updated',
          entityType: 'Contract',
          entityId: id,
          changedFields: Object.keys(data),
          // Previous → new, so a later price dispute can be reconstructed.
          reason: TRACKED.filter((f) => f in data)
            .map((f) => [f, display((existing as Record<string, unknown>)[f]), display(data[f])] as const)
            .filter(([, before, after]) => before !== after)
            .map(([f, before, after]) => `${f}: ${before} → ${after}`)
            .join('; ') || undefined,
        },
      });
    });
  }

  /** Audit trail of one contract, newest first. */
  async history(householdId: string, id: string) {
    const found = await this.prisma.contract.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!found) throw new NotFoundException('Contrato não encontrado.');
    const events = await this.prisma.auditEvent.findMany({
      where: { householdId, entityType: 'Contract', entityId: id },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return events.map((e) => ({ action: e.action, occurredAt: e.occurredAt.toISOString(), changes: e.reason }));
  }

  /** The provider must belong to the same household and be active. */
  private async assertProvider(householdId: string, providerId: string): Promise<void> {
    const found = await this.prisma.provider.findFirst({
      where: { id: providerId, householdId },
      select: { isActive: true },
    });
    if (!found) throw new NotFoundException('Fornecedor não encontrado.');
    if (found.isActive === false) {
      throw new BadRequestException('O fornecedor está arquivado. Reative-o para criar novos contratos.');
    }
  }

  private async assertCategory(householdId: string, categoryId: string): Promise<void> {
    const found = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { type: true },
    });
    if (!found) throw new NotFoundException('Categoria não encontrada.');
    if (found.type !== 'EXPENSE') {
      throw new BadRequestException('Um contrato só pode ter uma categoria de despesa.');
    }
  }
}
