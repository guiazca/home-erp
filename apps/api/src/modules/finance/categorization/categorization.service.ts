import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { normalizeDescription } from '../imports/csv-parser';
import { MATCH_TYPES } from './rule-matcher';
import { RULE_ORDER } from './rule-order';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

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
      orderBy: RULE_ORDER,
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
      // The lock makes two identical requests wait for each other: the second one finds the first rule.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`categorization-rules:${householdId}`}))`;
      const twin = await tx.categorizationRule.findFirst({
        where: {
          householdId,
          categoryId: input.categoryId,
          matchType: input.matchType ?? 'CONTAINS',
          pattern: { equals: input.pattern.trim(), mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (twin) throw new ConflictException({ messageCode: 'CATEGORIZATION_RULE_DUPLICATE' });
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
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'categorization_rule.created',
          entityType: 'CategorizationRule',
          entityId: created.id,
          changedFields: ['pattern', 'matchType', 'categoryId'],
          changes: auditChanges(null, created, ['name', 'matchType', 'pattern', 'categoryId', 'priority', 'isActive']),
        },
      });
      return created;
    });
    return { id: rule.id };
  }

  async update(householdId: string, id: string, input: RuleInput, actorId?: string) {
    const existing = await this.prisma.categorizationRule.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException({ messageCode: 'CATEGORIZATION_RULE_NOT_FOUND' });
    if (input.pattern !== undefined || input.matchType !== undefined) {
      this.validate(input.matchType ?? existing.matchType, input.pattern ?? existing.pattern);
    }
    // Keeping the category it already has is not a choice of an archived one.
    if (input.categoryId && input.categoryId !== existing.categoryId) await this.assertCategory(householdId, input.categoryId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.categorization_rules WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const before = await tx.categorizationRule.findFirst({ where: { id, householdId } });
      const after = await tx.categorizationRule.update({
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
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'categorization_rule.updated',
          entityType: 'CategorizationRule',
          entityId: id,
          changedFields: Object.keys(input),
          changes: auditChanges(before, after, ['name', 'matchType', 'pattern', 'categoryId', 'priority', 'isActive']),
        },
      });
    });
  }

  async remove(householdId: string, id: string, actorId?: string) {
    const existing = await this.prisma.categorizationRule.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException({ messageCode: 'CATEGORIZATION_RULE_NOT_FOUND' });
    await this.prisma.$transaction(async (tx) => {
      await tx.categorizationRule.delete({ where: { id } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'categorization_rule.deleted',
          entityType: 'CategorizationRule',
          entityId: id,
          changedFields: [],
          changes: auditChanges(existing, null, ['name', 'matchType', 'pattern', 'categoryId', 'priority', 'isActive']),
        },
      });
    });
  }

  private validate(matchType: string, pattern: string): void {
    if (!(MATCH_TYPES as readonly string[]).includes(matchType)) {
      throw new BadRequestException({
        messageCode: 'CATEGORIZATION_MATCH_TYPE_INVALID',
        messageParams: { types: MATCH_TYPES.join(', ') },
      });
    }
    if (normalizeDescription(pattern).length < 3) {
      throw new BadRequestException({ messageCode: 'CATEGORIZATION_PATTERN_TOO_SHORT' });
    }
  }

  /** The category must be of this household and not archived. Either type: imports pick by the sign of the line. */
  private async assertCategory(householdId: string, categoryId: string): Promise<void> {
    const found = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { isArchived: true },
    });
    if (!found) throw new NotFoundException({ messageCode: 'CATEGORY_NOT_FOUND' });
    if (found.isArchived) throw new BadRequestException({ messageCode: 'CATEGORY_ARCHIVED' });
  }
}
