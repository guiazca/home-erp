import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { normalizeDescription } from '../imports/csv-parser';
import { MATCH_TYPES } from './rule-matcher';

export interface RuleInput {
  name?: string;
  matchType?: string;
  pattern?: string;
  categoryId?: string;
  priority?: number;
  isActive?: boolean;
}

/** Regras de categorização do household. Tudo filtrado por householdId (invariante I1). */
@Injectable()
export class CategorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string) {
    const rules = await this.prisma.categorizationRule.findMany({
      where: { householdId },
      include: { category: { select: { id: true, name: true, parent: { select: { name: true } } } } },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return rules.map((r) => ({
      id: r.id,
      name: r.name,
      matchType: r.matchType,
      pattern: r.pattern,
      priority: r.priority,
      isActive: r.isActive,
      version: r.version,
      category: {
        id: r.category.id,
        path: r.category.parent ? `${r.category.parent.name} / ${r.category.name}` : r.category.name,
      },
    }));
  }

  async create(householdId: string, input: Required<Pick<RuleInput, 'pattern' | 'categoryId'>> & RuleInput, actorId?: string) {
    this.validate(input.matchType ?? 'CONTAINS', input.pattern);
    await this.assertCategory(householdId, input.categoryId);
    const rule = await this.prisma.$transaction(async (tx) => {
      const created = await tx.categorizationRule.create({
        data: {
          id: newId(),
          householdId,
          categoryId: input.categoryId,
          name: input.name?.trim() || input.pattern.trim(),
          matchType: input.matchType ?? 'CONTAINS',
          pattern: input.pattern.trim(),
          priority: input.priority ?? 100,
        },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'categorization_rule.created',
          entityType: 'CategorizationRule',
          entityId: created.id,
          changedFields: ['pattern', 'matchType', 'categoryId'],
        },
      });
      return created;
    });
    return { id: rule.id };
  }

  async update(householdId: string, id: string, input: RuleInput, actorId?: string) {
    const existing = await this.prisma.categorizationRule.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException({ message: 'Regra não encontrada.', messageCode: 'CATEGORIZATION_RULE_NOT_FOUND' });
    if (input.pattern !== undefined || input.matchType !== undefined) {
      this.validate(input.matchType ?? existing.matchType, input.pattern ?? existing.pattern);
    }
    if (input.categoryId) await this.assertCategory(householdId, input.categoryId);
    await this.prisma.$transaction(async (tx) => {
      await tx.categorizationRule.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.matchType !== undefined ? { matchType: input.matchType } : {}),
          ...(input.pattern !== undefined ? { pattern: input.pattern.trim() } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          version: { increment: 1 },
        },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'categorization_rule.updated',
          entityType: 'CategorizationRule',
          entityId: id,
          changedFields: Object.keys(input),
        },
      });
    });
  }

  async remove(householdId: string, id: string, actorId?: string) {
    const existing = await this.prisma.categorizationRule.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException({ message: 'Regra não encontrada.', messageCode: 'CATEGORIZATION_RULE_NOT_FOUND' });
    await this.prisma.$transaction(async (tx) => {
      await tx.categorizationRule.delete({ where: { id } });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'categorization_rule.deleted',
          entityType: 'CategorizationRule',
          entityId: id,
          changedFields: [],
        },
      });
    });
  }

  private validate(matchType: string, pattern: string): void {
    if (!(MATCH_TYPES as readonly string[]).includes(matchType)) {
      throw new BadRequestException({
        message: `Tipo de correspondência inválido. Use: ${MATCH_TYPES.join(', ')}.`,
        messageCode: 'CATEGORIZATION_MATCH_TYPE_INVALID',
        messageParams: { types: MATCH_TYPES.join(', ') },
      });
    }
    if (normalizeDescription(pattern).length < 3) {
      throw new BadRequestException({ message: 'O padrão tem de ter pelo menos 3 caracteres úteis.', messageCode: 'CATEGORIZATION_PATTERN_TOO_SHORT' });
    }
  }

  /** A categoria tem de ser do mesmo household. */
  private async assertCategory(householdId: string, categoryId: string): Promise<void> {
    const found = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { id: true },
    });
    if (!found) throw new NotFoundException({ message: 'Categoria não encontrada.', messageCode: 'CATEGORY_NOT_FOUND' });
  }
}
