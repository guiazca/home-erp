import { IsOptionalNotNull } from '../shared/validation';
import { Body, Controller, Get, Post, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { HouseholdId } from '../auth/session.guard';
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
    return all.map((c) => ({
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
  ) {
    if (input.parentId) {
      const parent = await this.prisma.category.findFirst({
        where: { id: input.parentId, householdId },
      });
      if (!parent) throw new NotFoundException('Categoria-mãe não encontrada.');
    }
    return this.prisma.category.create({
      data: {
        id: newId(),
        householdId,
        name: input.name,
        type: input.type,
        parentId: input.parentId,
      },
    });
  }

  async update(householdId: string, id: string, input: { name?: string; isArchived?: boolean }) {
    const existing = await this.prisma.category.findFirst({ where: { id, householdId } });
    if (!existing) throw new NotFoundException('Categoria não encontrada.');
    return this.prisma.category.update({ where: { id }, data: input });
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

  @Get('flat')
  flat(@HouseholdId() householdId: string) {
    return this.categories.flat(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateCategoryDto) {
    return this.categories.create(householdId, dto);
  }

  @Patch(':id')
  update(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categories.update(householdId, id, dto);
  }
}
