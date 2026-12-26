import { IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Get, Post, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Category, Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { newId } from '../../../shared/id';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

/** What the API says about one category after writing it, never the stored row (FIN-023). */
function presentCategory({ id, name, type, parentId, icon, color, isArchived, sortOrder }: Category) {
  return { id, name, type, parentId, icon, color, isArchived, sortOrder };
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Devolve a árvore de categorias do household. */
  async tree(householdId: string) {
    const all = await this.prisma.category.findMany({
      where: { householdId, isArchived: false },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const roots = all.filter((c) => c.parentId === null);
    return roots.map((root) => ({
      id: root.id,
      name: root.name,
      type: root.type,
      icon: root.icon,
      children: all.filter((c) => c.parentId === root.id).map((c) => ({ id: c.id, name: c.name, type: c.type })),
    }));
  }

  async flat(householdId: string) {
    const all = await this.prisma.category.findMany({
      where: { householdId, isArchived: false },
      include: { parent: { select: { name: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    // Alphabetical by parent, then by subcategory: the seed's sortOrder only orders siblings.
    const collator = new Intl.Collator('pt', { sensitivity: 'base' });
    const top = (c: (typeof all)[number]) => c.parent?.name ?? c.name;
    const own = (c: (typeof all)[number]) => (c.parent ? c.name : '');
    return [...all]
      .sort((a, b) => collator.compare(top(a), top(b)) || collator.compare(own(a), own(b)))
      .map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parentId: c.parentId,
        path: c.parent ? `${c.parent.name} / ${c.name}` : c.name,
      }));
  }

  async create(householdId: string, input: { name: string; type: 'INCOME' | 'EXPENSE'; parentId?: string }, actorId?: string) {
    return this.refusingTakenName(async (tx) => {
      if (input.parentId) {
        // Locked, so the parent cannot be archived while the subcategory is being written.
        await this.lock(tx, householdId, input.parentId);
        const parent = await tx.category.findFirst({
          where: { id: input.parentId, householdId },
          select: { type: true, parentId: true, isArchived: true },
        });
        if (!parent) throw new NotFoundException({ messageCode: 'CATEGORY_PARENT_NOT_FOUND' });
        if (parent.isArchived) throw new BadRequestException({ messageCode: 'CATEGORY_PARENT_ARCHIVED' });
        // The tree shows two levels; a grandchild would never appear, so it is refused here.
        if (parent.parentId !== null) throw new BadRequestException({ messageCode: 'CATEGORY_DEPTH_EXCEEDED' });
        if (parent.type !== input.type) throw new BadRequestException({ messageCode: 'CATEGORY_TYPE_MISMATCH' });
      }
      const category = await tx.category.create({
        data: {
          id: newId(),
          householdId,
          name: input.name,
          type: input.type,
          parentId: input.parentId,
        },
      });
      await this.audit(
        tx,
        householdId,
        'category.created',
        category.id,
        ['name', 'type', 'parentId'],
        auditChanges(null, category, ['name', 'type', 'parentId']),
        actorId,
      );
      return presentCategory(category);
    });
  }

  async update(householdId: string, id: string, input: { name?: string; isArchived?: boolean }, actorId?: string) {
    return this.refusingTakenName(async (tx) => {
      // Locked, then read: the event says what this change did, even against another.
      await this.lock(tx, householdId, id);
      const existing = await tx.category.findFirst({ where: { id, householdId } });
      if (!existing) throw new NotFoundException({ messageCode: 'CATEGORY_NOT_FOUND' });
      // An archived parent hides its subcategories in the tree, so neither is left behind it.
      if (input.isArchived === true) {
        const active = await tx.category.count({ where: { householdId, parentId: id, isArchived: false } });
        if (active > 0) throw new BadRequestException({ messageCode: 'CATEGORY_HAS_ACTIVE_CHILDREN' });
      }
      if (input.isArchived === false && existing.parentId) {
        await this.lock(tx, householdId, existing.parentId);
        const parent = await tx.category.findFirst({ where: { id: existing.parentId, householdId }, select: { isArchived: true } });
        if (parent?.isArchived) throw new BadRequestException({ messageCode: 'CATEGORY_PARENT_ARCHIVED_REACTIVATE' });
      }
      const updated = await tx.category.update({ where: { id }, data: input });
      const toggled = input.isArchived !== undefined && input.isArchived !== existing.isArchived;
      await this.audit(
        tx,
        householdId,
        toggled ? (input.isArchived ? 'category.archived' : 'category.reactivated') : 'category.updated',
        id,
        Object.entries(input)
          .filter(([, v]) => v !== undefined)
          .map(([k]) => k),
        auditChanges(existing, input, ['name', 'isArchived']),
        actorId,
      );
      return presentCategory(updated);
    });
  }

  /** NO KEY UPDATE does not hold up movements being filed under the category. */
  private lock(tx: Prisma.TransactionClient, householdId: string, id: string) {
    return tx.$queryRaw`SELECT id FROM finance.categories WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
  }

  /** The unique indexes (roots and subcategories) decide a taken name, also under concurrency. */
  private async refusingTakenName<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(work);
    } catch (error) {
      if ((error as { code?: unknown }).code === 'P2002') throw new ConflictException({ messageCode: 'CATEGORY_NAME_TAKEN' });
      throw error;
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    householdId: string,
    action: string,
    entityId: string,
    changedFields: string[],
    changes: Prisma.InputJsonObject,
    actorId?: string,
  ) {
    return tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action,
        entityType: 'Category',
        entityId,
        changedFields,
        changes,
      },
    });
  }
}

export class CreateCategoryDto {
  @IsString() @Length(1, 100) name!: string;
  @IsEnum(['INCOME', 'EXPENSE'] as const) type!: 'INCOME' | 'EXPENSE';
  @IsOptional() @IsUUID() parentId?: string;
}

export class UpdateCategoryDto {
  @IsOptionalNotNull() @IsString() @Length(1, 100) name?: string;
  @IsOptionalNotNull() @IsBoolean() isArchived?: boolean;
}

@Controller('finance/categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  tree(@HouseholdId() householdId: string) {
    return this.categories.tree(householdId);
  }

  @ApiReadOnlyAllowed()
  @Get('flat')
  flat(@HouseholdId() householdId: string) {
    return this.categories.flat(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateCategoryDto) {
    return this.categories.create(householdId, dto, auth.userId);
  }

  @Patch(':id')
  update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categories.update(householdId, id, dto, auth.userId);
  }
}
