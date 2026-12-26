import { IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Get, Post, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { CategoriesService } from './categories.service';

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
