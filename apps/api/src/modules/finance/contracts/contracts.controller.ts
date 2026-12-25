import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Delete, Get, HttpCode, Logger, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { PageQueryDto } from '../../../shared/page-query.dto';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, IsUrl, Length, Matches, Max, Min } from 'class-validator';

/** Only web links. Local paths and schemes such as javascript: or data: are refused (issue #276). */
type UrlOptions = NonNullable<Parameters<typeof IsUrl>[0]>;
const DOCUMENT_URL: UrlOptions = { protocols: ['http', 'https'], require_protocol: true, require_tld: false, disallow_auth: true };
import { ContractsService } from './contracts.service';
import { MAX_LOCK_IN_MONTHS } from './lock-in';
import { ContractAuditService } from './contract-audit.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

const FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
const PRICE_TYPES = ['FIXED', 'VARIABLE'] as const;
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

/** Why a payment is unlinked from a bill. Required, as for refunds (FIN-27). */
export class UnlinkPaymentDto {
  @IsString() @Length(1, 500) @Matches(/\S/) reason!: string;
}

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
  @IsString() @IsCurrencyCode() currency!: string;
  @IsOptional() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @IsCivilDate() startDate!: string;
  @IsOptional() @IsCivilDate() endDate?: string;
  @IsOptional() @IsCivilDate() lockInUntil?: string;
  /** Duration counted from the start date; the server computes the end. Not with lockInUntil. */
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LOCK_IN_MONTHS) lockInMonths?: number;
  @IsOptional() @IsCivilDate() promoEndsOn?: string;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(730) noticePeriodDays?: number;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @IsOptional() @IsUrl(DOCUMENT_URL) @Length(1, 2048) documentUrl?: string;
}

export class UpdateContractDto {
  @IsOptionalNotNull() @IsCivilDate() priceEffectiveFrom?: string;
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
  @IsOptionalNotNull() @IsString() @IsCurrencyCode() currency?: string;
  @IsOptionalNotNull() @IsEnum(FREQUENCIES) frequency?: (typeof FREQUENCIES)[number];
  @IsOptionalNotNull() @IsCivilDate() startDate?: string;
  @IsOptional() @IsCivilDate() endDate?: string | null;
  @IsOptional() @IsCivilDate() lockInUntil?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LOCK_IN_MONTHS) lockInMonths?: number | null;
  @IsOptional() @IsCivilDate() promoEndsOn?: string | null;
  @IsOptionalNotNull() @IsBoolean() autoRenew?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(730) noticePeriodDays?: number | null;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string | null;
  @IsOptional() @IsUrl(DOCUMENT_URL) @Length(1, 2048) documentUrl?: string | null;
}

@Controller('finance/contracts')
export class ContractsController {
  constructor(
    private readonly contracts: ContractsService,
    private readonly audit: ContractAuditService,
  ) {}

  @ApiReadOnlyAllowed()
  @Get()
  list(@HouseholdId() householdId: string) {
    return this.contracts.list(householdId);
  }

  @Get(':id/history')
  history(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string, @Query() page: PageQueryDto) {
    return this.contracts.history(householdId, id, page);
  }

  @Get(':id/bills')
  bills(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string, @Query() page: PageQueryDto) {
    return this.audit.billsOfContract(householdId, id, page);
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
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateContractDto) {
    return this.contracts.create(householdId, dto, auth.userId);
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
@Controller('finance/bills')
export class BillAuditController {
  private readonly logger = new Logger(BillAuditController.name);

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
    await this.reaudit(householdId, id);
    return result;
  }

  /** The link is saved either way; a failed re-audit is only logged (senior review, 01b FIN-38). */
  private async reaudit(householdId: string, billId: string) {
    await this.audit.auditBill(householdId, billId, true).catch((error: unknown) => {
      this.logger.error(JSON.stringify({ msg: 'bill_audit_failed', billId, error: (error as Error).name }));
    });
  }

  @Delete(':id/payments/:transactionId')
  async unlink(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
    @Body() dto: UnlinkPaymentDto,
  ) {
    const result = await this.audit.unlinkPayment(householdId, id, transactionId, dto.reason, auth.userId);
    await this.reaudit(householdId, id);
    return result;
  }
}
