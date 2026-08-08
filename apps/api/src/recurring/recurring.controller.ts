import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsBoolean, IsEnum, IsISO8601, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { RecurringService } from './recurring.service';
import { HouseholdId } from '../auth/session.guard';

const FREQUENCIES = [
  'DAILY',
  'WEEKLY',
  'BIWEEKLY',
  'MONTHLY',
  'BIMONTHLY',
  'QUARTERLY',
  'SEMIANNUAL',
  'ANNUAL',
] as const;

export class CreateRecurringDto {
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @Matches(/^\d+(\.\d{1,6})?$/) expectedAmount?: string;
  @IsOptional() @IsBoolean() isVariable?: boolean;
  @Matches(/^[A-Za-z]{3}$/) currency!: string;
  @IsEnum(FREQUENCIES) frequency!: (typeof FREQUENCIES)[number];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) dayOfMonth?: number;
  @IsISO8601() startDate!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60) toleranceDays?: number;
  @IsOptional() @Matches(/^\d+(\.\d{1,2})?$/) variancePercent?: string;
}

export class MatchChargeDto {
  @IsUUID() transactionId!: string;
}

@Controller('recurring')
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.recurring.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateRecurringDto) {
    return this.recurring.create(householdId, {
      ...dto,
      startDate: new Date(dto.startDate),
    });
  }

  @Post(':id/generate')
  generate(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.recurring
      .generateCharges(householdId, id, 6)
      .then((created) => ({ created }));
  }

  @Post('charges/:chargeId/match')
  match(
    @HouseholdId() householdId: string,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @Body() dto: MatchChargeDto,
  ) {
    return this.recurring.matchCharge(householdId, chargeId, dto.transactionId);
  }
}
