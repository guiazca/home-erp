import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { likeLiteral } from '../../../shared/like';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

export interface ProviderInput {
  name?: string;
  serviceType?: string | null;
  country?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

type ProviderData = Partial<Record<'name' | 'serviceType' | 'country' | 'notes' | 'isActive', unknown>>;

/**
 * Names of the fields whose value really changes. A field sent with the same value
 * is not a change, so it is not recorded (invariant I6: names only, never values).
 */
export function changedProviderFields(existing: Record<string, unknown>, data: ProviderData): string[] {
  return Object.entries(data)
    .filter(([key, value]) => value !== undefined && value !== existing[key])
    .map(([key]) => key);
}

/** Household suppliers. They are archived, never deleted: contracts and bills point at them. */
@Injectable()
export class ProvidersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string) {
    const providers = await this.prisma.provider.findMany({
      where: { householdId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { contracts: true, bills: true } } },
    });
    return providers.map((p) => ({
      id: p.id,
      name: p.name,
      serviceType: p.serviceType,
      country: p.country,
      notes: p.notes,
      isActive: p.isActive,
      contractCount: p._count.contracts,
      billCount: p._count.bills,
    }));
  }

  async create(householdId: string, input: ProviderInput & { name: string }, actorId?: string) {
    const id = newId();
    return this.prisma.$transaction(async (tx) => {
      await this.lockNames(tx, householdId);
      const name = await this.assertNameFree(tx, householdId, input.name);
      const provider = await tx.provider.create({
        data: {
          id,
          householdId,
          name,
          serviceType: input.serviceType?.trim() || null,
          country: input.country?.toUpperCase() || null,
          notes: input.notes?.trim() || null,
        },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'provider.created',
          entityType: 'Provider',
          entityId: id,
          changes: auditChanges(null, provider, ['name', 'serviceType', 'country', 'notes', 'isActive']),
        },
      });
      return provider;
    });
  }

  async update(householdId: string, id: string, input: ProviderInput, actorId?: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockNames(tx, householdId);
      const existing = await tx.provider.findFirst({ where: { id, householdId } });
      if (!existing) throw new NotFoundException({ messageCode: 'PROVIDER_NOT_FOUND' });
      const data = {
        name: input.name === undefined ? undefined : await this.assertNameFree(tx, householdId, input.name, id),
        serviceType: input.serviceType === undefined ? undefined : input.serviceType?.trim() || null,
        country: input.country === undefined ? undefined : input.country?.toUpperCase() || null,
        notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
        isActive: input.isActive,
      };
      const toggled = input.isActive !== undefined && input.isActive !== existing.isActive;
      await tx.provider.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: toggled ? (input.isActive ? 'provider.reactivated' : 'provider.archived') : 'provider.updated',
          entityType: 'Provider',
          entityId: id,
          changedFields: changedProviderFields(existing, data),
          changes: auditChanges(existing, data, ['name', 'serviceType', 'country', 'notes', 'isActive']),
        },
      });
    });
    return { id };
  }

  /**
   * Audit trail of one supplier, newest first, one page at a time (DE-12). Only the
   * names of the changed fields are returned, never their values (invariant I6).
   */
  async history(householdId: string, id: string, filters: { limit?: number; cursor?: string } = {}) {
    const found = await this.prisma.provider.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!found) throw new NotFoundException({ messageCode: 'PROVIDER_NOT_FOUND' });
    const limit = pageSize(filters.limit);
    const where = { householdId, entityType: 'Provider', entityId: id };
    // The cursor only marks a position: it must be an event of this supplier and household.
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
      items: page.items.map((e) => ({ action: e.action, occurredAt: e.occurredAt.toISOString(), changedFields: e.changedFields })),
      nextCursor: page.nextCursor,
    };
  }

  /**
   * Advisory lock first (ADR-0027): there is no unique index ignoring case, so
   * providers of a household are written one at a time. It also holds still the
   * state that decides the audit action.
   */
  private async lockNames(tx: Prisma.TransactionClient, householdId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`provider-names:${householdId}`}))`;
  }

  private async assertNameFree(tx: Prisma.TransactionClient, householdId: string, raw: string, exceptId?: string): Promise<string> {
    const name = raw.trim();
    if (!name) throw new BadRequestException({ messageCode: 'PROVIDER_NAME_EMPTY' });
    const taken = await tx.provider.findFirst({
      where: { householdId, name: { equals: likeLiteral(name), mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (taken) throw new ConflictException({ messageCode: 'PROVIDER_NAME_TAKEN' });
    return name;
  }
}
