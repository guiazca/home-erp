import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsInt, IsOptional, ValidateIf, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { CardsService } from './cards.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { IsCurrencyCode } from '../../../shared/validation';

export class CreateCardDto {
  @IsString() @Length(1, 100) name!: string;
  @IsCurrencyCode() currency!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(31) closingDay!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(31) dueDay!: number;
  @IsOptional() @Matches(/^\d{1,14}(\.\d{1,6})?$/) creditLimit?: string;
  @IsOptional() @Matches(/^\d{4}$/) lastFour?: string;
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) issuerCountry?: string;
  @IsOptional() @IsUUID() institutionId?: string;
  @IsOptional() @IsUUID() paymentAccountId?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
}

export class UpdateCardDto {
  @IsOptional() @IsString() @Length(1, 100) name?: string;
  /** null = remover o limite. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(/^\d{1,14}(\.\d{1,6})?$/) creditLimit?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(/^\d{4}$/) lastFour?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() paymentAccountId?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() holderPersonId?: string | null;
}

export class ListUnassignedQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsUUID() cursor?: string;
}

@Controller('finance/cards')
export class CardsController {
  constructor(private readonly cards: CardsService) {}

  @ApiReadOnlyAllowed()
  @Get()
  list(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext) {
    return this.cards.list(householdId, auth);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateCardDto) {
    return this.cards.create(householdId, dto, auth.userId);
  }

  @Patch(':id')
  async update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCardDto,
  ) {
    await this.cards.assertCardVisible(householdId, id, auth);
    return this.cards.update(householdId, id, dto, auth.userId);
  }

  @Post(':id/archive')
  async archive(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.cards.assertCardVisible(householdId, id, auth);
    return this.cards.archive(householdId, id, auth.userId);
  }

  @Post(':id/reactivate')
  async reactivate(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.cards.assertCardVisible(householdId, id, auth);
    return this.cards.reactivate(householdId, id, auth.userId);
  }

  @ApiReadOnlyAllowed()
  @Get(':id/statements')
  statements(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cards.listStatements(householdId, id, auth);
  }

  @Get(':id/unassigned-movements')
  unassigned(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListUnassignedQuery,
  ) {
    return this.cards.unassignedMovements(householdId, id, auth, { limit: query.limit, cursor: query.cursor });
  }

  @Post(':id/unassigned-movements/:transactionId/assign')
  assign(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
  ) {
    return this.cards.assignMovement(householdId, id, transactionId, auth, auth.userId);
  }

  @Get('statements/:statementId')
  statementDetail(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('statementId', ParseUUIDPipe) statementId: string,
  ) {
    return this.cards.statementDetail(householdId, statementId, auth);
  }
}
