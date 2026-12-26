import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { RecurringService } from './recurring.service';
import { lastChargeDate, planEnd, type BillingTiming } from './end-plan';
import { formatIso, toCivil } from '../../../shared/dates';
import { UUID_RE } from '../../../shared/id';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

// DAILY não é suportado pelo cálculo de vencimentos (cairia num calendário mensal): recusado.
const FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
// Como em calendário: `null` é um valor válido (remover), por isso a validação só se aplica quando não é null.
const notNull = (_o: unknown, v: unknown) => v !== null;
const BILLING_TIMINGS = ['ADVANCE', 'ARREARS'] as const;
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

export class CreateRecurringDto {
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() contractId?: string;
  @IsOptional() @IsUUID() responsiblePersonId?: string;
  @IsOptional() @Matches(/^\d{1,14}(\.\d{1,6})?$/) expectedAmount?: string;
  @IsOptional() @IsBoolean() isVariable?: boolean;
  @IsCurrencyCode() currency!: string;
  @IsEnum(FREQUENCIES) frequency!: (typeof FREQUENCIES)[number];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) dayOfMonth?: number;
  @IsCivilDate() startDate!: string;
  /** Last day a charge may fall on. Omitted = open-ended. */
  @IsOptional() @IsCivilDate() endDate?: string;
  /** `ADVANCE` (default): paid at the start of the cycle, stops on `endDate`. `ARREARS`: paid at the end, last charge is partial. */
  @IsOptional() @IsIn(BILLING_TIMINGS) billingTiming?: BillingTiming;
  /** The partial final charge, as corrected by the owner. `ARREARS` only; otherwise it is computed. */
  @IsOptional() @Matches(MONEY) endEstimate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60) toleranceDays?: number;
  @IsOptional() @Matches(/^\d{1,4}(\.\d{1,2})?$/) variancePercent?: string;
}

/** Query of the end-date preview: the same schedule and end the rule would be saved with. */
export class EndPreviewQuery {
  @IsCivilDate() startDate!: string;
  @IsEnum(FREQUENCIES) frequency!: (typeof FREQUENCIES)[number];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) dayOfMonth?: number;
  @IsCivilDate() endDate!: string;
  @IsOptional() @IsIn(BILLING_TIMINGS) billingTiming?: BillingTiming;
  @IsOptional() @Matches(MONEY) expectedAmount?: string;
  /** The rule's currency: the estimate is rounded to its minor units. Defaults to EUR. */
  @IsOptional() @IsCurrencyCode() currency?: string;
}

export class UpdateRecurringDto {
  @IsOptionalNotNull() @IsString() @Length(1, 120) name?: string;
  /** `null` remove a categoria/conta. */
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsUUID() accountId?: string | null;
  @IsOptional() @IsUUID() contractId?: string | null;
  @IsOptional() @IsUUID() responsiblePersonId?: string | null;
  @IsOptional() @Matches(/^\d{1,14}(\.\d{1,6})?$/) expectedAmount?: string | null;
  @IsOptionalNotNull() @IsBoolean() isVariable?: boolean;
  @IsOptionalNotNull() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) dayOfMonth?: number;
  /** `null` removes the end date. */
  @IsOptional() @ValidateIf(notNull) @IsCivilDate() endDate?: string | null;
  @IsOptional() @IsIn(BILLING_TIMINGS) billingTiming?: BillingTiming;
  @IsOptional() @Matches(MONEY) endEstimate?: string;
  @IsOptionalNotNull() @Type(() => Number) @IsInt() @Min(0) @Max(60) toleranceDays?: number;
  @IsOptionalNotNull() @Matches(/^\d{1,4}(\.\d{1,2})?$/) variancePercent?: string;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
}

export class MatchChargeDto {
  @IsUUID() transactionId!: string;
}

export class DismissChargeDto {
  @IsString() @Length(3, 500) reason!: string;
}

@Controller('finance/recurring')
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @ApiReadOnlyAllowed()
  @Get()
  list(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext) {
    return this.recurring.list(householdId, auth);
  }

  /** Read only: the last charge a given end date and mode would leave. Writes nothing. */
  @Get('end-preview')
  endPreview(@Query() q: EndPreviewQuery) {
    const startDate = new Date(q.startDate);
    const schedule = { startDate, frequency: q.frequency, dayOfMonth: q.dayOfMonth ?? toCivil(startDate).day };
    const endDate = new Date(q.endDate);
    const timing = q.billingTiming ?? 'ADVANCE';
    return {
      lastChargeDate: formatIso(lastChargeDate(schedule, endDate, timing)),
      estimatedAmount: planEnd(schedule, endDate, timing, q.expectedAmount ?? null, undefined, q.currency ?? 'EUR').estimate,
    };
  }

  @Get(':id/dismissed-charges')
  listDismissed(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    // Same query contract as GET /inbox: a malformed cursor gives an empty page and a bad limit
    // falls back to the default. The service caps limit at 200.
    if (cursor && !UUID_RE.test(String(cursor))) return { items: [], nextCursor: null };
    const parsedLimit = Number(limit);
    return this.recurring.listDismissed(householdId, id, auth, {
      cursor: cursor || undefined,
      limit: Number.isInteger(parsedLimit) && parsedLimit >= 1 ? parsedLimit : undefined,
    });
  }

  @Post()
  async create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateRecurringDto) {
    await this.recurring.assertAccountsVisible(householdId, dto.accountId, auth);
    return this.recurring.create(
      householdId,
      { ...dto, startDate: new Date(dto.startDate), endDate: dto.endDate ? new Date(dto.endDate) : undefined },
      auth.userId,
    );
  }

  @Patch(':id')
  async update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRecurringDto,
  ) {
    await this.recurring.assertRuleVisible(householdId, id, auth);
    if (dto.accountId) await this.recurring.assertAccountsVisible(householdId, dto.accountId, auth);
    const endDate = dto.endDate === undefined ? undefined : dto.endDate === null ? null : new Date(dto.endDate);
    return this.recurring.update(householdId, id, { ...dto, endDate }, auth.userId);
  }

  @Post(':id/generate')
  async generate(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.recurring.assertRuleVisible(householdId, id, auth);
    return this.recurring.generateCharges(householdId, id, 6).then((created) => ({ created }));
  }

  @Post('charges/:chargeId/match')
  async match(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @Body() dto: MatchChargeDto,
  ) {
    await this.recurring.assertChargeVisible(householdId, chargeId, auth);
    return this.recurring.matchCharge(householdId, chargeId, dto.transactionId, auth.userId);
  }

  @Post('charges/:chargeId/dismiss')
  async dismiss(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @Body() dto: DismissChargeDto,
  ) {
    await this.recurring.assertChargeVisible(householdId, chargeId, auth);
    return this.recurring.dismissCharge(householdId, chargeId, dto.reason, auth.userId);
  }
}
