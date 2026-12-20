import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { likeLiteral } from '../shared/like';

export interface ProviderInput {
  name?: string;
  serviceType?: string | null;
  country?: string | null;
  notes?: string | null;
  isActive?: boolean;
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
          serviceType: input.serviceType || null,
          country: input.country?.toUpperCase() || null,
          notes: input.notes?.trim() || null,
        },
      });
      await tx.auditEvent.create({
        data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action: 'provider.created', entityType: 'Provider', entityId: id },
      });
      return provider;
    });
  }

  async update(householdId: string, id: string, input: ProviderInput, actorId?: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockNames(tx, householdId);
      const existing = await tx.provider.findFirst({ where: { id, householdId } });
      if (!existing) throw new NotFoundException({ message: 'Fornecedor não encontrado.', messageCode: 'PROVIDER_NOT_FOUND' });
      const data = {
        name: input.name === undefined ? undefined : await this.assertNameFree(tx, householdId, input.name, id),
        serviceType: input.serviceType === undefined ? undefined : input.serviceType || null,
        country: input.country === undefined ? undefined : input.country?.toUpperCase() || null,
        notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
        isActive: input.isActive,
      };
      const toggled = input.isActive !== undefined && input.isActive !== existing.isActive;
      await tx.provider.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: toggled ? (input.isActive ? 'provider.reactivated' : 'provider.archived') : 'provider.updated',
          entityType: 'Provider',
          entityId: id,
          changedFields: Object.entries(data).filter(([, v]) => v !== undefined).map(([k]) => k),
        },
      });
    });
    return { id };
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
    if (!name) throw new BadRequestException({ message: 'O nome não pode estar vazio.', messageCode: 'PROVIDER_NAME_EMPTY' });
    const taken = await tx.provider.findFirst({
      where: { householdId, name: { equals: likeLiteral(name), mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (taken) throw new ConflictException({ message: 'Já existe um fornecedor com este nome.', messageCode: 'PROVIDER_NAME_TAKEN' });
    return name;
  }
}
