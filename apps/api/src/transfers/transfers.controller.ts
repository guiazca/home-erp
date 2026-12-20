import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { TransferPairingService } from './transfer-pairing.service';
import { Auth, HouseholdId } from '../auth/session.guard';
import { IsCivilDate, IsOptionalNotNull } from '../shared/validation';
import type { AuthenticatedContext } from '../auth/auth.service';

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
}

@Controller('transfers')
export class TransfersController {
  constructor(private readonly pairing: TransferPairingService) {}

  @Get('candidates')
  candidates(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() q: CandidatesQuery) {
    return this.pairing.candidates(householdId, auth, q.from ? new Date(q.from) : undefined, q.to ? new Date(q.to) : undefined);
  }

  @Post('pair')
  async pair(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: PairDto) {
    await this.pairing.assertPairVisible(householdId, [dto.debitTransactionId, dto.creditTransactionId], auth);
    return this.pairing.pair(householdId, dto.debitTransactionId, dto.creditTransactionId, auth.userId, dto.statementId, dto.allowExcess);
  }
}
