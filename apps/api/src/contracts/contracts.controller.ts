import { IsOptionalNotNull } from '../shared/validation';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsEnum, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { ContractsService } from './contracts.service';
import { HouseholdId } from '../auth/session.guard';

const FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
const MONEY = /^\d+(\.\d{1,6})?$/;
const ISO_DATE = { strict: true, strictSeparator: true } as const;

export class CreateContractDto {
  @IsUUID() providerId!: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 80) customerRef?: string;
  @IsOptional() @Matches(MONEY) contractedAmount?: string;
  @IsString() @Matches(/^[A-Za-z]{3}$/) currency!: string;
  @IsOptional() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @IsISO8601(ISO_DATE) startDate!: string;
  @IsOptional() @IsISO8601(ISO_DATE) endDate?: string;
  @IsOptional() @IsISO8601(ISO_DATE) lockInUntil?: string;
  @IsOptional() @IsISO8601(ISO_DATE) promoEndsOn?: string;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(730) noticePeriodDays?: number;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

export class UpdateContractDto {
  @IsOptionalNotNull() @IsUUID() providerId?: string;
  @IsOptionalNotNull() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 80) customerRef?: string | null;
  @IsOptional() @Matches(MONEY) contractedAmount?: string | null;
  @IsOptionalNotNull() @IsString() @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptionalNotNull() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @IsOptionalNotNull() @IsISO8601(ISO_DATE) startDate?: string;
  @IsOptional() @IsISO8601(ISO_DATE) endDate?: string | null;
  @IsOptional() @IsISO8601(ISO_DATE) lockInUntil?: string | null;
  @IsOptional() @IsISO8601(ISO_DATE) promoEndsOn?: string | null;
  @IsOptionalNotNull() @IsBoolean() autoRenew?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(730) noticePeriodDays?: number | null;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string | null;
}

@Controller('contracts')
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.contracts.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateContractDto) {
    return this.contracts.create(householdId, dto);
  }

  @Patch(':id')
  @HttpCode(204)
  async update(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
  ) {
    await this.contracts.update(householdId, id, dto);
  }
}
