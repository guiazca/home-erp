import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { CardsService } from './cards.service';
import { HouseholdId } from '../auth/session.guard';

export class CreateCardDto {
  @IsString() @Length(1, 100) name!: string;
  @Matches(/^[A-Za-z]{3}$/) currency!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(31) closingDay!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(31) dueDay!: number;
  @IsOptional() @Matches(/^\d+(\.\d{1,6})?$/) creditLimit?: string;
  @IsOptional() @Matches(/^\d{4}$/) lastFour?: string;
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) issuerCountry?: string;
  @IsOptional() @IsUUID() institutionId?: string;
  @IsOptional() @IsUUID() paymentAccountId?: string;
}

@Controller('cards')
export class CardsController {
  constructor(private readonly cards: CardsService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.cards.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateCardDto) {
    return this.cards.create(householdId, dto);
  }

  @Get(':id/statements')
  statements(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.cards.listStatements(householdId, id);
  }

  @Get('statements/:statementId')
  statementDetail(
    @HouseholdId() householdId: string,
    @Param('statementId', ParseUUIDPipe) statementId: string,
  ) {
    return this.cards.statementDetail(householdId, statementId);
  }
}
