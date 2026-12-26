import { logFailure } from '../../../shared/log-failure';
import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../../../shared/validation';
import { PageQueryDto } from '../../../shared/page-query.dto';
import { Body, Controller, Get, HttpCode, Logger, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { BenefitCardsService } from './benefit-cards.service';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

/** Amounts travel as strings. A decimal does not survive JSON as a number. */
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;
const SIGNED_MONEY = /^-?\d{1,14}(\.\d{1,6})?$/;
const KEY = /^[A-Za-z0-9_-]{8,80}$/;
const notNull = (_o: unknown, v: unknown) => v !== null;

export class UpdateBenefitCardDto {
  @IsOptionalNotNull() @IsString() @Length(1, 100) name?: string;
  /** null removes the issuer. */
  @IsOptional() @ValidateIf(notNull) @IsString() @Length(1, 100) issuerName?: string | null;
  /** Only the last four digits: never a full number, PIN or credential. */
  @IsOptional()
  @ValidateIf(notNull)
  @Matches(/^\d{4}$/, { message: 'VALIDATION_LAST_FOUR_DIGITS' })
  lastFour?: string | null;
  /** null = shared by the household. */
  @IsOptional() @ValidateIf(notNull) @IsUUID() holderPersonId?: string | null;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  /** Whole days before a validity end that asks for attention; null restores the default (30). */
  @IsOptional() @ValidateIf(notNull) @IsInt() @Min(0) @Max(365) validityAlertDays?: number | null;
  /** Accepted only while the card has no movements. */
  @IsOptionalNotNull() @Matches(SIGNED_MONEY) openingBalance?: string;
  @IsOptional() @ValidateIf(notNull) @Matches(MONEY) expectedTopUpAmount?: string | null;
  @IsOptional() @ValidateIf(notNull) @IsInt() @Min(1) @Max(31) expectedTopUpDay?: number | null;
}

export class TopUpLinkDto {
  @IsUUID() topUpId!: string;
  @IsUUID() bankTransactionId!: string;
  @IsIn(['CONFIRMED', 'REJECTED']) decision!: 'CONFIRMED' | 'REJECTED';
}

export class CreateBenefitCardDto {
  @IsString() @Length(1, 100) name!: string;
  @IsCurrencyCode() currency!: string;
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) country?: string;
  @IsOptional() @IsString() @Length(1, 100) issuerName?: string;
  @IsOptional() @Matches(/^\d{4}$/, { message: 'VALIDATION_LAST_FOUR_DIGITS' }) lastFour?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @IsOptional() @Matches(MONEY) openingBalance?: string;
  @IsOptional() @IsCivilDate() openingBalanceDate?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) validityAlertDays?: number;
  @IsOptional() @Matches(MONEY) expectedTopUpAmount?: string;
  @IsOptional() @IsInt() @Min(1) @Max(31) expectedTopUpDay?: number;
}

export class TopUpDto {
  @Matches(MONEY) amount!: string;
  @IsCivilDate() date!: string;
  @IsOptional() @IsString() @Length(1, 200) description?: string;
  @Matches(KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
  /** Último dia válido do carregamento, se o emissor o indicar (issue #287). */
  @IsOptional() @IsCivilDate() validUntil?: string;
}

export class OtherPaymentDto {
  @IsUUID() accountId!: string;
  @Matches(MONEY) amount!: string;
}

export class PurchaseDto {
  /** Total of the purchase, including any part paid with other money. */
  @Matches(MONEY) amount!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsUUID() categoryId!: string;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => OtherPaymentDto) otherPayment?: OtherPaymentDto;
  @Matches(KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
}

export class PurchasePreviewDto {
  @Matches(MONEY) amount!: string;
  /** Part paid with other money, when the purchase is mixed. */
  @IsOptional() @Matches(MONEY) otherAmount?: string;
}

export class OverviewQuery {
  @IsOptional() @IsCivilDate() month?: string;
  /** A view filter only: the household visibility policy is unchanged. */
  @IsOptional() @IsUUID() holderPersonId?: string;
}

/** Movements of one card: cursor-paged (cursor-page.ts), or only the reversible purchases. */
export class BenefitMovementsQuery extends PageQueryDto {
  /** `true` returns only the purchases that can still be reversed; the import uses it. */
  @IsOptional() @IsIn(['true', 'false']) reversibleOnly?: 'true' | 'false';
}

@Controller('finance/benefit-cards')
export class BenefitCardsController {
  private readonly logger = new Logger(BenefitCardsController.name);

  constructor(
    private readonly cards: BenefitCardsService,
    private readonly audit: ContractAuditService,
  ) {}

  @Get()
  overview(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: OverviewQuery) {
    return this.cards.overview(householdId, auth, query.month ? new Date(query.month) : undefined, query.holderPersonId);
  }

  @Get('report')
  async report(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: OverviewQuery) {
    const month = query.month ? new Date(query.month) : await this.cards.today(householdId);
    return this.cards.report(householdId, auth, month, query.holderPersonId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateBenefitCardDto) {
    return this.cards.create(
      householdId,
      {
        ...dto,
        openingBalanceDate: dto.openingBalanceDate ? new Date(dto.openingBalanceDate) : undefined,
      },
      auth.userId,
    );
  }

  @Patch(':id')
  async update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBenefitCardDto,
  ) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.update(householdId, id, dto, auth.userId);
  }

  @Post(':id/archive')
  async archive(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.archive(householdId, id, auth.userId);
  }

  @Post(':id/reactivate')
  async reactivate(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.reactivate(householdId, id, auth.userId);
  }

  @Get(':id/movements')
  movements(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: BenefitMovementsQuery,
  ) {
    return this.cards.movements(householdId, id, auth, {
      limit: query.limit,
      cursor: query.cursor,
      reversibleOnly: query.reversibleOnly === 'true',
    });
  }

  /** Read-only suggestions linking top-ups to bank movements (issue #288). Never writes. */
  @Get(':id/top-up-matches')
  async topUpMatches(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.topUpMatches(householdId, id, auth);
  }

  /** A person confirms or rejects a suggested bank source for a top-up (issue #288). */
  @Post(':id/top-up-links')
  async decideTopUpLink(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TopUpLinkDto,
  ) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.decideTopUpLink(householdId, id, dto, auth);
  }

  @Post(':id/top-ups')
  async topUp(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TopUpDto,
  ) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    const validUntil = dto.validUntil ? new Date(dto.validUntil) : undefined;
    return this.cards.topUp(householdId, id, { ...dto, date: new Date(dto.date), validUntil }, auth.userId);
  }

  /** The accounts that may pay the rest of a mixed purchase on this card. */
  @Get(':id/payment-accounts')
  async paymentAccounts(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.paymentAccounts(householdId, id, auth);
  }

  /** What a purchase would take from the card, before it is recorded. Never writes. */
  @Post(':id/purchases/preview')
  @HttpCode(200)
  async previewPurchase(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchasePreviewDto,
  ) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.previewPurchase(householdId, id, dto, auth);
  }

  @Post(':id/purchases')
  async purchase(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseDto,
  ) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    return this.cards.purchase(householdId, id, { ...dto, date: new Date(dto.date) }, auth.userId);
  }

  @Post(':id/purchases/:purchaseId/reversals')
  async reverse(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Body() dto: TopUpDto,
  ) {
    await this.cards.assertVisibleCard(householdId, id, auth);
    // Validity belongs to top-ups only: a reversal never carries it.
    const result = await this.cards.reverse(
      householdId,
      id,
      purchaseId,
      { ...dto, date: new Date(dto.date), validUntil: undefined },
      auth.userId,
    );
    // A reversal can leave a paid bill waiting for an explanation (C7-C).
    await this.audit.reauditAfterRefundChange(householdId, [purchaseId]).catch(logFailure(this.logger, 're-audit after reversal failed'));
    return result;
  }
}
