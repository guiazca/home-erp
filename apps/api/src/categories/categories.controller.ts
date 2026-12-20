import { IsOptionalNotNull } from '../shared/validation';
import { Body, Controller, Get, Post, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { newId } from '../shared/id';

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
      children: all
        .filter((c) => c.parentId === root.id)
        .map((c) => ({ id: c.id, name: c.name, type: c.type })),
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

  async create(
    householdId: string,
    input: { name: string; type: 'INCOME' | 'EXPENSE'; parentId?: string },
    actorId?: string,
  ) {
    if (input.parentId) {
      const parent = await this.prisma.category.findFirst({
        where: { id: input.parentId, householdId },
      });
      if (!parent) throw new NotFoundException({ message: 'Categoria-mãe não encontrada.', messageCode: 'CATEGORY_PARENT_NOT_FOUND' });
    }
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.category.create({
        data: {
          id: newId(),
          householdId,
          name: input.name,
          type: input.type,
          parentId: input.parentId,
        },
      });
      await this.audit(tx, householdId, 'category.created', category.id, ['name', 'type', 'parentId'], actorId);
      return category;
    });
  }

  async update(householdId: string, id: string, input: { name?: string; isArchived?: boolean }, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Locked, then read: the event says what this change did, even against another.
      // NO KEY UPDATE does not hold up movements being filed under the category.
      await tx.$queryRaw`SELECT id FROM categories WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
      const existing = await tx.category.findFirst({ where: { id, householdId } });
      if (!existing) throw new NotFoundException({ message: 'Categoria não encontrada.', messageCode: 'CATEGORY_NOT_FOUND' });
      const updated = await tx.category.update({ where: { id }, data: input });
      const toggled = input.isArchived !== undefined && input.isArchived !== existing.isArchived;
      await this.audit(
        tx,
        householdId,
        toggled ? (input.isArchived ? 'category.archived' : 'category.reactivated') : 'category.updated',
        id,
        Object.entries(input).filter(([, v]) => v !== undefined).map(([k]) => k),
        actorId,
      );
      return updated;
    });
  }

  private audit(
    tx: Prisma.TransactionClient,
    householdId: string,
    action: string,
    entityId: string,
    changedFields: string[],
    actorId?: string,
  ) {
    return tx.auditEvent.create({
      data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'Category', entityId, changedFields },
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

@Controller('categories')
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
