import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';
import { RefundsService } from './refunds.service';
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { IsOptionalNotNull } from '../shared/validation';

export class AllocationDto {
  @IsUUID() expenseTransactionId!: string;
  @Matches(/^\d{1,14}(\.\d{1,6})?$/, { message: 'amount tem de ser um decimal positivo em string' }) amount!: string;
}

export class LinkRefundDto {
  @IsUUID() creditTransactionId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(120)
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
  constructor(private readonly refunds: RefundsService) {}

  @Post('refunds/links')
  link(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: LinkRefundDto) {
    return this.refunds.link(householdId, dto, auth.userId);
  }

  @Post('refunds/links/:id/unlink')
  unlink(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UnlinkRefundDto,
  ) {
    return this.refunds.unlink(householdId, id, dto.reason, auth.userId);
  }

  @Get('refunds/candidates')
  candidates(@HouseholdId() householdId: string, @Query() query: CandidatesQuery) {
    return this.refunds.candidates(householdId, query.creditId, query.search);
  }

  @Get('transactions/:id/refunds')
  detail(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.detail(householdId, id);
  }
}
