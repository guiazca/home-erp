import { IsOptionalNotNull } from '../shared/validation';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsEnum, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { ContractsService } from './contracts.service';
import { ContractAuditService } from './contract-audit.service';
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';

const FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
const PRICE_TYPES = ['FIXED', 'VARIABLE'] as const;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;
const ISO_DATE = { strict: true, strictSeparator: true } as const;

export class CreateContractDto {
  @IsUUID() providerId!: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 80) customerRef?: string;
  @IsOptional() @Matches(MONEY) contractedAmount?: string;
  @IsOptional() @IsEnum(PRICE_TYPES) priceType?: (typeof PRICE_TYPES)[number];
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
  @IsOptional() @IsUUID() responsiblePersonId?: string;
  @IsOptional() @Matches(MONEY) discountAmount?: string;
  @IsOptional() @Matches(MONEY) toleranceAmount?: string;
  @IsString() @Matches(/^[A-Za-z]{3}$/) currency!: string;
  @IsOptional() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) startDate!: string;
  @IsOptional() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) endDate?: string;
  @IsOptional() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) lockInUntil?: string;
  @IsOptional() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) promoEndsOn?: string;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(730) noticePeriodDays?: number;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

export class UpdateContractDto {
  @IsOptionalNotNull() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) priceEffectiveFrom?: string;
  @IsOptionalNotNull() @IsBoolean() confirmPastPrice?: boolean;
  @IsOptionalNotNull() @IsUUID() providerId?: string;
  @IsOptionalNotNull() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 80) customerRef?: string | null;
  @IsOptional() @Matches(MONEY) contractedAmount?: string | null;
  @IsOptionalNotNull() @IsEnum(PRICE_TYPES) priceType?: (typeof PRICE_TYPES)[number];
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsUUID() holderPersonId?: string | null;
  @IsOptional() @IsUUID() responsiblePersonId?: string | null;
  @IsOptional() @Matches(MONEY) discountAmount?: string | null;
  @IsOptionalNotNull() @Matches(MONEY) toleranceAmount?: string;
  @IsOptionalNotNull() @IsString() @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptionalNotNull() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @IsOptionalNotNull() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) startDate?: string;
  @IsOptional() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) endDate?: string | null;
  @IsOptional() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) lockInUntil?: string | null;
  @IsOptional() @Matches(DATE_ONLY) @IsISO8601(ISO_DATE) promoEndsOn?: string | null;
  @IsOptionalNotNull() @IsBoolean() autoRenew?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(730) noticePeriodDays?: number | null;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string | null;
}

@Controller('contracts')
export class ContractsController {
  constructor(
    private readonly contracts: ContractsService,
    private readonly audit: ContractAuditService,
  ) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.contracts.list(householdId);
  }

  @Get(':id/history')
  history(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.history(householdId, id);
  }

  @Get(':id/bills')
  bills(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.audit.billsOfContract(householdId, id);
  }

  /** Contract × a bank debit that has no bill. POST records the alert; GET only reads. */
  @Get(':id/debits/:transactionId/audit')
  debitAudit(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
  ) {
    return this.audit.auditDebit(householdId, id, transactionId, false);
  }

  @Post(':id/debits/:transactionId/audit')
  recordDebitAudit(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
  ) {
    return this.audit.auditDebit(householdId, id, transactionId, true);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateContractDto) {
    return this.contracts.create(householdId, dto);
  }

  @Patch(':id')
  @HttpCode(204)
  async update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
  ) {
    await this.contracts.update(householdId, id, dto, auth.userId);
  }
}

export class LinkPaymentDto {
  @IsUUID() transactionId!: string;
  /** Only when the debit pays several bills; omitted = the whole remainder. */
  @IsOptionalNotNull() @Matches(MONEY) amount?: string;
}

/** Bill-level audit: contract × bill × the bank debits linked to the bill. */
@Controller('bills')
export class BillAuditController {
  constructor(private readonly audit: ContractAuditService) {}

  @Get(':id/audit')
  read(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.audit.auditBill(householdId, id, false);
  }

  @Post(':id/audit')
  record(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.audit.auditBill(householdId, id, true);
  }

  @Post(':id/payments')
  link(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LinkPaymentDto,
  ) {
    return this.linkAndCheck(householdId, id, dto, auth.userId);
  }

  /** Detection is automatic after a new fact; it never links or pays anything. */
  private async linkAndCheck(householdId: string, id: string, dto: LinkPaymentDto, userId: string) {
    const result = await this.audit.linkPayment(householdId, id, dto.transactionId, userId, dto.amount);
    await this.audit.auditBill(householdId, id, true);
    return result;
  }

  @Delete(':id/payments/:transactionId')
  async unlink(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
  ) {
    const result = await this.audit.unlinkPayment(householdId, id, transactionId, auth.userId);
    await this.audit.auditBill(householdId, id, true);
    return result;
  }
}
