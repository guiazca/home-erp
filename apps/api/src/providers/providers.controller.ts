import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { ProvidersService } from './providers.service';
import { HouseholdId } from '../auth/session.guard';
import { IsOptionalNotNull } from '../shared/validation';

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

@Controller('providers')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.providers.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateProviderDto) {
    return this.providers.create(householdId, dto);
  }

  @Patch(':id')
  update(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProviderDto,
  ) {
    return this.providers.update(householdId, id, dto);
  }
}
