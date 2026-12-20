import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { ExchangeRatesService } from './exchange-rates.service';
import { Auth, HouseholdId } from '../auth/session.guard';
import { UUID_RE } from '../shared/id';
import type { AuthenticatedContext } from '../auth/auth.service';
import { BadRequestException } from '@nestjs/common';
import { IsCivilDate, IsCurrencyCode } from '../shared/validation';

export class CreateRateDto {
  @Matches(/^[A-Z]{3}$/) @IsCurrencyCode() fromCurrency!: string;
  @Matches(/^[A-Z]{3}$/) @IsCurrencyCode() toCurrency!: string;
  /** Units of toCurrency per 1 unit of fromCurrency, positive decimal string. */
  @Matches(/^\d{1,12}(\.\d{1,12})?$/) rate!: string;
  @IsCivilDate() referenceDate!: string;
  /** Where the rate comes from; mandatory so every rate is auditable. */
  @IsString() @Length(3, 200) source!: string;
  @IsOptional() @IsString() @Length(1, 500) note?: string;
}

@Controller('exchange-rates')
export class ExchangeRatesController {
  constructor(private readonly rates: ExchangeRatesService) {}

  @Get()
  list(
    @HouseholdId() householdId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    // A malformed cursor yields an empty page, as in the inbox; it never reaches the database.
    if (cursor && !UUID_RE.test(cursor)) return { items: [], nextCursor: null };
    const parsedLimit = Number(limit);
    return this.rates.list(householdId, {
      cursor: cursor || undefined,
      limit: Number.isInteger(parsedLimit) && parsedLimit >= 1 ? parsedLimit : undefined,
    });
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateRateDto) {
    if (dto.fromCurrency === dto.toCurrency) {
      throw new BadRequestException({ message: 'As moedas de origem e destino têm de ser diferentes.', messageCode: 'EXCHANGE_RATE_SAME_CURRENCY' });
    }
    if (/^0+(\.0+)?$/.test(dto.rate)) {
      throw new BadRequestException({ message: 'A taxa tem de ser positiva.', messageCode: 'EXCHANGE_RATE_NOT_POSITIVE' });
    }
    return this.rates.create(householdId, { ...dto, referenceDate: new Date(dto.referenceDate) }, auth.userId);
  }
}
