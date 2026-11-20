import { Body, Controller, Get, Post } from '@nestjs/common';
import { IsISO8601, IsOptional, IsString, Length, Matches } from 'class-validator';
import { ExchangeRatesService } from './exchange-rates.service';
import { HouseholdId } from '../auth/session.guard';
import { BadRequestException } from '@nestjs/common';

export class CreateRateDto {
  @Matches(/^[A-Z]{3}$/) fromCurrency!: string;
  @Matches(/^[A-Z]{3}$/) toCurrency!: string;
  /** Units of toCurrency per 1 unit of fromCurrency, positive decimal string. */
  @Matches(/^\d{1,12}(\.\d{1,12})?$/) rate!: string;
  @IsISO8601({ strict: true }) referenceDate!: string;
  /** Where the rate comes from; mandatory so every rate is auditable. */
  @IsString() @Length(3, 200) source!: string;
  @IsOptional() @IsString() @Length(1, 500) note?: string;
}

@Controller('exchange-rates')
export class ExchangeRatesController {
  constructor(private readonly rates: ExchangeRatesService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.rates.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateRateDto) {
    if (dto.fromCurrency === dto.toCurrency) {
      throw new BadRequestException('As moedas de origem e destino têm de ser diferentes.');
    }
    if (/^0+(\.0+)?$/.test(dto.rate)) {
      throw new BadRequestException('A taxa tem de ser positiva.');
    }
    return this.rates.create(householdId, { ...dto, referenceDate: new Date(dto.referenceDate) });
  }
}
