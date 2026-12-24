import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { ProvidersService } from './providers.service';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { IsOptionalNotNull } from '../../../shared/validation';
import { PageQueryDto } from '../../../shared/page-query.dto';

export class CreateProviderDto {
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 40) serviceType?: string;
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) country?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

export class UpdateProviderDto {
  @IsOptionalNotNull() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @Length(1, 40) serviceType?: string | null;
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) country?: string | null;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string | null;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
}

@Controller('finance/providers')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.providers.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateProviderDto) {
    return this.providers.create(householdId, dto, auth.userId);
  }

  @Patch(':id')
  update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProviderDto,
  ) {
    return this.providers.update(householdId, id, dto, auth.userId);
  }

  @Get(':id/history')
  history(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string, @Query() page: PageQueryDto) {
    return this.providers.history(householdId, id, page);
  }
}
