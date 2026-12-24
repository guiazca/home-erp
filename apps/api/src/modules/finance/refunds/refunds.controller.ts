import { Body, Controller, Get, Logger, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { RefundsService } from './refunds.service';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { logFailure } from '../../../shared/log-failure';
import { IsOptionalNotNull } from '../../../shared/validation';

export class AllocationDto {
  @IsUUID() expenseTransactionId!: string;
  @Matches(/^\d{1,14}(\.\d{1,6})?$/, { message: 'VALIDATION_AMOUNT_NOT_DECIMAL' }) amount!: string;
}

export class LinkRefundDto {
  @IsUUID() creditTransactionId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(120)
  // Without this, a list inside the list passed and failed later with a 500.
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations!: AllocationDto[];

  @IsOptionalNotNull() @IsString() @MaxLength(500) note?: string;
}

export class UnlinkRefundDto {
  @IsString() @Length(1, 500) reason!: string;
}

export class CandidatesQuery {
  @IsUUID() creditId!: string;
  @IsOptionalNotNull() @IsString() @MaxLength(100) search?: string;
}

@Controller()
export class RefundsController {
  private readonly logger = new Logger(RefundsController.name);

  constructor(
    private readonly refunds: RefundsService,
    private readonly audit: ContractAuditService,
  ) {}

  /** The link is saved either way; a failed re-audit is logged, never reported as a failed link. */
  private async reaudit(householdId: string, ids: string[]) {
    await this.audit.reauditAfterRefundChange(householdId, ids).catch(logFailure(this.logger, 're-audit after refund change failed'));
  }

  @Post('finance/refunds/links')
  async link(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: LinkRefundDto) {
    await this.refunds.assertVisibleIn(householdId, [dto.creditTransactionId, ...dto.allocations.map((a) => a.expenseTransactionId)], auth);
    const result = await this.refunds.link(householdId, dto, auth.userId);
    await this.reaudit(
      householdId,
      dto.allocations.map((a) => a.expenseTransactionId),
    );
    return result;
  }

  @Post('finance/refunds/links/:id/unlink')
  async unlink(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UnlinkRefundDto,
  ) {
    await this.refunds.assertLinkVisible(householdId, id, auth);
    const result = await this.refunds.unlink(householdId, id, dto.reason, auth.userId);
    await this.reaudit(householdId, [result.creditTransactionId]);
    return result;
  }

  @Get('finance/refunds/candidates')
  candidates(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: CandidatesQuery) {
    return this.refunds.candidates(householdId, query.creditId, auth, query.search);
  }

  @Get('finance/transactions/:id/refunds')
  detail(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.detail(householdId, id, auth);
  }
}
