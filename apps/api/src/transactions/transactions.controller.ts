import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Logger } from '@nestjs/common';
import { ContractAuditService } from '../contracts/contract-audit.service';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TransactionsService } from './transactions.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../auth/session.guard';
import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../shared/validation';
import type { AuthenticatedContext } from '../auth/auth.service';

/** Montantes viajam como string. Um decimal não sobrevive a JSON como número. */
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

export class CreateExpenseDto {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() cardId?: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY, { message: 'amount tem de ser um decimal positivo em string' }) amount!: string;
  @IsCurrencyCode() currency!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 120) merchantName?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,80}$/) idempotencyKey?: string;
  /** Compra em moeda estrangeira no cartão: valor e moeda originais (issue #2). */
  @IsOptional() @Matches(MONEY, { message: 'originalAmount tem de ser um decimal positivo em string' }) originalAmount?: string;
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
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,80}$/) idempotencyKey?: string;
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
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,80}$/) idempotencyKey?: string;
}

export class PayCardDto {
  @IsUUID() cardId!: string;
  @IsUUID() fromAccountId!: string;
  @Matches(MONEY) @Matches(/[1-9]/, { message: 'amount tem de ser maior do que zero' }) amount!: string;
  @IsCivilDate() date!: string;
  @IsOptional() @IsUUID() statementId?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  @IsOptionalNotNull() @IsBoolean() allowExcess?: boolean;
  /** A bank expense of this account that is this payment: replaced by it, never automatically. */
  @IsOptional() @IsUUID() linkToTransactionId?: string;
  /** The person states this payment is another movement than the bank expense shown. */
  @IsOptional() @IsBoolean() separateMovement?: boolean;
  /** Required with allowExcess: without the limit, only the key stops a double submit. */
  @ValidateIf((o: PayCardDto, v) => o.allowExcess === true || v !== undefined)
  @Matches(/^[A-Za-z0-9_-]{8,80}$/, { message: 'idempotencyKey é obrigatória para pagar a mais' })
  idempotencyKey?: string;
}

export class CardPaymentCandidatesQuery {
  @IsUUID() fromAccountId!: string;
  @Matches(MONEY) amount!: string;
  @IsCivilDate() date!: string;
}

export class CardRefundDto {
  @IsUUID() cardId!: string;
  @IsUUID() categoryId!: string;
  @Matches(MONEY, { message: 'amount tem de ser um decimal positivo em string' }) @Matches(/[1-9]/, { message: 'amount tem de ser maior do que zero' }) amount!: string;
  @IsCivilDate() date!: string;
  @IsString() @Length(1, 200) description!: string;
  @IsOptionalNotNull() @IsUUID() purchaseTransactionId?: string;
  @Matches(/^[A-Za-z0-9_-]{8,80}$/) idempotencyKey!: string;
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
}

export class ListTransactionsQuery {
  @IsOptional() @IsCivilDate() from?: string;
  @IsOptional() @IsCivilDate() to?: string;
  @IsOptional() @IsCivilDate() purchasedTo?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
  @IsOptional() @IsUUID() responsiblePersonId?: string;
  @IsOptional() @IsEnum(['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT', 'BENEFIT_LOAD'] as const) kind?: string;
  @IsOptional() @IsString() @Length(1, 100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsUUID() cursor?: string;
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

@Controller('transactions')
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
  async createExpense(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Body() dto: CreateExpenseDto,
  ) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createExpense(
      householdId,
      { ...dto, date: new Date(dto.date) },
      auth.userId,
    );
  }

  @Post('income')
  async createIncome(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Body() dto: CreateIncomeDto,
  ) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createIncome(
      householdId,
      { ...dto, date: new Date(dto.date) },
      auth.userId,
    );
  }

  @Post('transfer')
  async createTransfer(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Body() dto: CreateTransferDto,
  ) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.createTransfer(
      householdId,
      { ...dto, date: new Date(dto.date) },
      auth.userId,
    );
  }

  @Post('card-payment')
  async payCard(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Body() dto: PayCardDto,
  ) {
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.transactions.payCardStatement(
      householdId,
      { ...dto, date: new Date(dto.date) },
      auth.userId,
    );
  }

  /** Bank expenses that may already hold a statement payment's debit (shown before paying). */
  @Get('card-payment-candidates')
  cardPaymentCandidates(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: CardPaymentCandidatesQuery) {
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
      await this.audit.reauditAfterRefundChange(householdId, [dto.purchaseTransactionId]).catch((error: unknown) => {
        this.logger.error(`re-audit after card refund failed: ${error instanceof Error ? error.message : 'unknown'}`);
      });
    }
    return result;
  }

  @Post('installment-purchase')
  async createInstallment(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Body() dto: CreateInstallmentDto,
  ) {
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
    await this.audit.reauditAfterRefundChange(householdId, [id]).catch((error: unknown) => {
      this.logger.error(`re-audit after cancellation failed: ${error instanceof Error ? error.message : 'unknown'}`);
    });
    return cancelled;
  }
}
