import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { TransferPairingService } from './transfer-pairing.service';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import { IsCivilDate, IsOptionalNotNull } from '../../../shared/validation';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

export class CandidatesQuery {
  @IsOptional() @IsCivilDate() from?: string;
  @IsOptional() @IsCivilDate() to?: string;
}

export class PairDto {
  @IsUUID() debitTransactionId!: string;
  @IsUUID() creditTransactionId!: string;
  /** Required when the money arrives on a credit card (unless paying in advance). */
  @IsOptionalNotNull() @IsUUID() statementId?: string;
  /** The person accepts that what exceeds the statement becomes credit. */
  @IsOptionalNotNull() @IsBoolean() allowExcess?: boolean;
  /** Bank fee charged on the debit (capital + fee = debit). Becomes an expense of the given category. */
  @IsOptionalNotNull() @Matches(/^\d{1,14}(\.\d{1,6})?$/) feeAmount?: string;
  @IsOptionalNotNull() @IsUUID() feeCategoryId?: string;
}

export class UnpairDto {
  @IsString() @Length(3, 500) reason!: string;
}

@Controller('finance/transfers')
export class TransfersController {
  constructor(private readonly pairing: TransferPairingService) {}

  @Get('candidates')
  candidates(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() q: CandidatesQuery) {
    return this.pairing.candidates(householdId, auth, q.from ? new Date(q.from) : undefined, q.to ? new Date(q.to) : undefined);
  }

  @Post('pair')
  async pair(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: PairDto) {
    await this.pairing.assertPairVisible(householdId, [dto.debitTransactionId, dto.creditTransactionId], auth);
    // A fee needs its category, and the category alone means nothing.
    if (dto.feeAmount !== undefined && !dto.feeCategoryId)
      throw new BadRequestException({ messageCode: 'TRANSACTION_FEE_CATEGORY_REQUIRED' });
    if (dto.feeCategoryId !== undefined && dto.feeAmount === undefined)
      throw new BadRequestException({ messageCode: 'TRANSFER_FEE_AMOUNT_REQUIRED' });
    const fee = dto.feeAmount !== undefined && dto.feeCategoryId ? { amount: dto.feeAmount, categoryId: dto.feeCategoryId } : undefined;
    return this.pairing.pair(
      householdId,
      dto.debitTransactionId,
      dto.creditTransactionId,
      auth.userId,
      dto.statementId,
      dto.allowExcess,
      fee,
    );
  }

  /** Desfaz um emparelhamento: só as transferências entre contas bancárias sem fatura ou parcela (issue #112). */
  @Post(':transferId/unpair')
  async unpair(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('transferId', ParseUUIDPipe) transferId: string,
    @Body() dto: UnpairDto,
  ) {
    await this.pairing.assertPairVisible(householdId, [transferId], auth);
    return this.pairing.unpair(householdId, transferId, dto.reason, auth.userId);
  }
}
