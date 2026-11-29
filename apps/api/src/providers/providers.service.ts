import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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
    const name = await this.assertNameFree(householdId, input.name);
    const id = newId();
    return this.prisma.$transaction(async (tx) => {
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
    const existing = await this.prisma.provider.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException('Fornecedor não encontrado.');
    const data = {
      name: input.name === undefined ? undefined : await this.assertNameFree(householdId, input.name, id),
      serviceType: input.serviceType === undefined ? undefined : input.serviceType || null,
      country: input.country === undefined ? undefined : input.country?.toUpperCase() || null,
      notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
      isActive: input.isActive,
    };
    const toggled = input.isActive !== undefined && input.isActive !== existing.isActive;
    await this.prisma.$transaction(async (tx) => {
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

  private async assertNameFree(householdId: string, raw: string, exceptId?: string): Promise<string> {
    const name = raw.trim();
    if (!name) throw new BadRequestException('O nome não pode estar vazio.');
    const taken = await this.prisma.provider.findFirst({
      where: { householdId, name: { equals: likeLiteral(name), mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (taken) throw new ConflictException('Já existe um fornecedor com este nome.');
    return name;
  }
}
