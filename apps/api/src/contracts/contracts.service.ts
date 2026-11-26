import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { formatIso, parseIso } from '../shared/dates';
import { toMoneyString } from '../shared/money';

export interface ContractInput {
  providerId?: string;
  name?: string;
  customerRef?: string | null;
  contractedAmount?: string | null;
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

/** Household contracts (contracted amount = level 1 of the three-level audit). Everything is scoped by householdId. */
@Injectable()
export class ContractsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string) {
    const contracts = await this.prisma.contract.findMany({
      where: { householdId },
      include: { provider: { select: { id: true, name: true, serviceType: true } } },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return contracts.map((c) => ({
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
    await this.assertProvider(householdId, input.providerId);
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
    if (input.providerId) await this.assertProvider(householdId, input.providerId);

    const data: Record<string, unknown> = {};
    if (input.providerId !== undefined) data.providerId = input.providerId;
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.customerRef !== undefined) data.customerRef = input.customerRef?.trim() || null;
    if (input.contractedAmount !== undefined) {
      data.contractedAmount = input.contractedAmount ? toMoneyString(input.contractedAmount) : null;
    }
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
      await tx.contract.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'contract.updated',
          entityType: 'Contract',
          entityId: id,
          changedFields: Object.keys(input),
        },
      });
    });
  }

  /** The provider must belong to the same household. */
  private async assertProvider(householdId: string, providerId: string): Promise<void> {
    const found = await this.prisma.provider.findFirst({ where: { id: providerId, householdId }, select: { id: true } });
    if (!found) throw new NotFoundException('Fornecedor não encontrado.');
  }
}
