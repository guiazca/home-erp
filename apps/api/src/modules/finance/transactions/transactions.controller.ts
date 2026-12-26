import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Logger } from '@nestjs/common';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { TransactionsService } from './transactions.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import { logFailure } from '../../../shared/log-failure';
import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../../../shared/validation';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

/** Montantes viajam como string. Um decimal não sobrevive a JSON como número. */
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

/** Every route that records money requires one: a repeated request records once (FIN-009). */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,80}$/;

export class CreateExpenseDto {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() cardId?: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY, { message: 'VALIDATION_AMOUNT_NOT_DECIMAL' }) amount!: string;
  @IsCurrencyCode() currency!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 120) merchantName?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @Matches(IDEMPOTENCY_KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
  /** Compra em moeda estrangeira no cartão: valor e moeda originais (issue #2). */
  @IsOptional() @Matches(MONEY, { message: 'VALIDATION_ORIGINAL_AMOUNT_NOT_DECIMAL' }) originalAmount?: string;
  @IsOptional() @IsCurrencyCode() originalCurrency?: string;
}

export class CreateIncomeDto {
  @IsUUID() accountId!: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY) amount!: string;
  @IsCurrencyCode() currency!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 120) merchantName?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @Matches(IDEMPOTENCY_KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
}

export class CreateTransferDto {
  @IsUUID() fromAccountId!: string;
  @IsUUID() toAccountId!: string;
  @Matches(MONEY) amount!: string;
  @IsCurrencyCode() currency!: string;
  @IsOptional() @Matches(MONEY) receivedAmount?: string;
  @IsOptional() @IsCurrencyCode() receivedCurrency?: string;
  @IsOptional() @Matches(/^\d{1,12}(\.\d{1,12})?$/) exchangeRate?: string;
  @IsOptional() @Matches(MONEY) feeAmount?: string;
  @IsOptional() @IsUUID() feeCategoryId?: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @Matches(IDEMPOTENCY_KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
}

export class PayCardDto {
  @IsUUID() cardId!: string;
  @IsUUID() fromAccountId!: string;
  @Matches(MONEY) @Matches(/[1-9]/, { message: 'VALIDATION_AMOUNT_NOT_POSITIVE' }) amount!: string;
  @IsCivilDate() date!: string;
  @IsOptional() @IsUUID() statementId?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @IsOptionalNotNull() @IsBoolean() allowExcess?: boolean;
  /** A bank expense of this account that is this payment: replaced by it, never automatically. */
  @IsOptional() @IsUUID() linkToTransactionId?: string;
  /** The person states this payment is another movement than the bank expense shown. */
  @IsOptional() @IsBoolean() separateMovement?: boolean;
  @Matches(IDEMPOTENCY_KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
}

export class CardPaymentCandidatesQuery {
  @IsUUID() fromAccountId!: string;
  @Matches(MONEY) amount!: string;
  @IsCivilDate() date!: string;
}

export class CardRefundDto {
  @IsUUID() cardId!: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY, { message: 'VALIDATION_AMOUNT_NOT_DECIMAL' })
  @Matches(/[1-9]/, { message: 'VALIDATION_AMOUNT_NOT_POSITIVE' })
  amount!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptionalNotNull() @IsUUID() purchaseTransactionId?: string;
  @Matches(IDEMPOTENCY_KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
}

export class CreateInstallmentDto {
  @IsUUID() cardId!: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY) totalAmount!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(120) installmentCount!: number;
  @IsCurrencyCode() currency!: string;
  @IsCivilDate() purchaseDate!: string;
  @IsOptional() @Matches(/^[12]\d{3}-(0[1-9]|1[0-2])$/) firstStatementMonth?: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 120) merchantName?: string;
  @IsOptional() @Matches(MONEY) financedAmount?: string;
  @Matches(IDEMPOTENCY_KEY, { message: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }) idempotencyKey!: string;
}

export class ListTransactionsQuery {
  @IsOptional() @IsCivilDate() from?: string;
  @IsOptional() @IsCivilDate() to?: string;
  @IsOptional() @IsCivilDate() purchasedTo?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
  @IsOptional() @IsUUID() responsiblePersonId?: string;
  @IsOptional() @IsIn(['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT', 'BENEFIT_LOAD']) kind?: string;
  @IsOptional() @IsString() @Length(1, 100) search?: string;
  /** Only movements in this currency (WEB-05-06: the debit picker asks the server, not the page). */
  @IsOptional() @IsCurrencyCode() currency?: string;
  /** `true` leaves out the reversals of other movements. */
  @IsOptional() @IsIn(['true', 'false']) excludeReversals?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsUUID() cursor?: string;
}

/** A correction: the expense as it should have been, and why. Card and installment purchases are not corrected here. */
export class CorrectExpenseDto {
  @IsUUID() accountId!: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY, { message: 'VALIDATION_AMOUNT_NOT_DECIMAL' }) amount!: string;
  @IsCurrencyCode() currency!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 120) merchantName?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @IsString() @Length(3, 500) reason!: string;
}

export class CancelDto {
  @IsString() @Length(3, 500) reason!: string;
}

export class SetResponsibleDto {
  /** null removes the link. */
  @ValidateIf((_o, v) => v !== null) @IsUUID() personId!: string | null;
}

export class RecategorizeDto {
  @IsUUID() categoryId!: string;
}

@Controller('finance/transactions')
export class TransactionsController {
  private readonly logger = new Logger(TransactionsController.name);

  constructor(
    private readonly transactions: TransactionsService,
    private readonly audit: ContractAuditService,
  ) {}

  @ApiReadOnlyAllowed()
  @Get()
  list(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: ListTransactionsQuery) {
    return this.transactions.list(householdId, auth, {
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      purchasedTo: query.purchasedTo ? new Date(query.purchasedTo) : undefined,
      accountId: query.accountId,
      categoryId: query.categoryId,
      holderPersonId: query.holderPersonId,
      responsiblePersonId: query.responsiblePersonId,
      kind: query.kind,
      search: query.search,
      currency: query.currency?.toUpperCase(),
      excludeReversals: query.excludeReversals === 'true',
      limit: query.limit,
      cursor: query.cursor,
    });
  }

  @Patch(':id/category')
  async recategorize(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecategorizeDto,
  ) {
    await this.transactions.assertVisible(householdId, id, auth);
    return this.transactions.recategorize(householdId, id, dto.categoryId, auth.userId);
  }

  @Patch(':id/responsible')
  async setResponsible(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetResponsibleDto,
  ) {
    await this.transactions.assertVisible(householdId, id, auth);
    return this.transactions.setResponsible(householdId, id, dto.personId, auth.userId);
  }

  @Get(':id/rule-proposal')
  async ruleProposal(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.transactions.assertVisible(householdId, id, auth);
    return this.transactions.proposeRule(householdId, id);
  }

  @Post('expense')
  async createExpense(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateExpenseDto) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createExpense(householdId, { ...dto, date: new Date(dto.date) }, auth.userId);
  }

  @Post('income')
  async createIncome(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateIncomeDto) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createIncome(householdId, { ...dto, date: new Date(dto.date) }, auth.userId);
  }

  @Post('transfer')
  async createTransfer(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateTransferDto) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createTransfer(householdId, { ...dto, date: new Date(dto.date) }, auth.userId);
  }

  @Post('card-payment')
  async payCard(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: PayCardDto) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.payCardStatement(householdId, { ...dto, date: new Date(dto.date) }, auth.userId);
  }

  /** Bank expenses that may already hold a statement payment's debit (shown before paying). */
  @Get('card-payment-candidates')
  cardPaymentCandidates(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Query() query: CardPaymentCandidatesQuery,
  ) {
    return this.transactions.cardPaymentCandidates(householdId, auth, {
      fromAccountId: query.fromAccountId,
      amount: query.amount,
      date: new Date(query.date),
    });
  }

  @Post('card-refund')
  async cardRefund(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CardRefundDto) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    const result = await this.transactions.recordCardRefund(householdId, { ...dto, date: new Date(dto.date) }, auth.userId);
    if (dto.purchaseTransactionId) {
      await this.audit
        .reauditAfterRefundChange(householdId, [dto.purchaseTransactionId])
        .catch(logFailure(this.logger, 're-audit after card refund failed'));
    }
    return result;
  }

  @Post('installment-purchase')
  async createInstallment(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateInstallmentDto) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createInstallmentPurchase(
      householdId,
      {
        ...dto,
        purchaseDate: new Date(dto.purchaseDate),
      },
      auth.userId,
    );
  }

  @Post(':id/correct')
  async correct(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectExpenseDto,
  ) {
    await this.transactions.assertVisible(householdId, id, auth);
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    const result = await this.transactions.correct(householdId, id, { ...dto, date: new Date(dto.date) }, auth.userId);
    // The cancelled movement and its replacement both change the refund and alert picture.
    await this.audit
      .reauditAfterRefundChange(householdId, [id, result.id])
      .catch(logFailure(this.logger, 're-audit after correction failed'));
    return result;
  }

  /** Voids every installment of a purchase at once, or refuses and changes nothing. */
  @Delete('installment-plans/:planId')
  async cancelInstallmentPlan(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() dto: CancelDto,
  ) {
    const { transactionIds, ...result } = await this.transactions.cancelInstallmentPlan(householdId, planId, dto.reason, auth, auth.userId);
    await this.audit
      .reauditAfterRefundChange(householdId, transactionIds)
      .catch(logFailure(this.logger, 're-audit after installment plan cancellation failed'));
    return result;
  }

  @Delete(':id')
  async cancel(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelDto,
  ) {
    await this.transactions.assertVisible(householdId, id, auth);
    const cancelled = await this.transactions.cancel(householdId, id, dto.reason, auth.userId);
    // Cancelling money received undoes its refund links: alerts follow.
    await this.audit.reauditAfterRefundChange(householdId, [id]).catch(logFailure(this.logger, 're-audit after cancellation failed'));
    return cancelled;
  }
}
