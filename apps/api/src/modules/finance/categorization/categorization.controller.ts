import { IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { CategorizationService } from './categorization.service';
import { MATCH_TYPES } from './rule-matcher';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

export class CreateRuleDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsIn(MATCH_TYPES) matchType?: string;
  @IsString() @Length(3, 200) pattern!: string;
  @IsUUID() categoryId!: string;
  @IsOptional() @IsInt() @Min(1) @Max(10000) priority?: number;
}

export class UpdateRuleDto {
  @IsOptionalNotNull() @IsString() @Length(1, 120) name?: string;
  @IsOptionalNotNull() @IsIn(MATCH_TYPES) matchType?: string;
  @IsOptionalNotNull() @IsString() @Length(3, 200) pattern?: string;
  @IsOptionalNotNull() @IsUUID() categoryId?: string;
  @IsOptionalNotNull() @IsInt() @Min(1) @Max(10000) priority?: number;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
}

@Controller('finance/categorization/rules')
export class CategorizationController {
  constructor(private readonly rules: CategorizationService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.rules.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateRuleDto) {
    return this.rules.create(householdId, dto, auth.userId);
  }

  @Patch(':id')
  @HttpCode(204)
  async update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRuleDto,
  ) {
    await this.rules.update(householdId, id, dto, auth.userId);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.rules.remove(householdId, id, auth.userId);
  }
}
