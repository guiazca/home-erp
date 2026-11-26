import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  IsArray,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Injectable, NotFoundException } from '@nestjs/common';
import { BillsService } from './bills.service';
import { PrismaService } from '../prisma/prisma.service';
import { HouseholdId } from '../auth/session.guard';
import { newId } from '../shared/id';

const MONEY = /^-?\d+(\.\d{1,6})?$/;
const QUANTITY = /^-?\d+(\.\d{1,6})?$/;

export class BillLineDto {
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 30) lineType?: string;
  @IsOptional() @Matches(QUANTITY) quantity?: string;
  @IsOptional() @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @Matches(/^-?\d+(\.\d{1,12})?$/) unitPrice?: string;
  @Matches(MONEY) amount!: string;
}

export class CreateBillDto {
  @IsUUID() providerId!: string;
  @IsOptional() @IsUUID() contractId?: string;
  @IsOptional() @IsString() @Length(1, 60) billNumber?: string;
  @IsISO8601() periodStart!: string;
  @IsISO8601() periodEnd!: string;
  @IsISO8601() issueDate!: string;
  @IsISO8601() dueDate!: string;
  @Matches(MONEY) totalAmount!: string;
  @Matches(/^[A-Za-z]{3}$/) currency!: string;
  @IsOptional() @Matches(QUANTITY) previousReading?: string;
  @IsOptional() @Matches(QUANTITY) currentReading?: string;
  @IsOptional() @Matches(QUANTITY) consumption?: string;
  @IsOptional() @IsString() @Length(1, 20) consumptionUnit?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BillLineDto)
  lines?: BillLineDto[];
}

export class CreateProviderDto {
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 40) serviceType?: string;
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) country?: string;
}

@Injectable()
export class ProvidersService {
  constructor(private readonly prisma: PrismaService) {}

  list(householdId: string) {
    return this.prisma.provider.findMany({
      where: { householdId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, serviceType: true, country: true },
    });
  }

  create(householdId: string, input: { name: string; serviceType?: string; country?: string }) {
    return this.prisma.provider.create({
      data: {
        id: newId(),
        householdId,
        name: input.name,
        serviceType: input.serviceType,
        country: input.country?.toUpperCase(),
      },
    });
  }

  async assertExists(householdId: string, providerId: string): Promise<void> {
    const provider = await this.prisma.provider.findFirst({
      where: { id: providerId, householdId },
      select: { id: true },
    });
    if (!provider) throw new NotFoundException('Fornecedor não encontrado.');
  }
}

@Controller('providers')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.providers.list(householdId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateProviderDto) {
    return this.providers.create(householdId, dto);
  }
}

@Controller('bills')
export class BillsController {
  constructor(private readonly bills: BillsService) {}

  @Post()
  create(@HouseholdId() householdId: string, @Body() dto: CreateBillDto) {
    return this.bills.create(householdId, {
      ...dto,
      periodStart: new Date(dto.periodStart),
      periodEnd: new Date(dto.periodEnd),
      issueDate: new Date(dto.issueDate),
      dueDate: new Date(dto.dueDate),
    });
  }

  /** Mapa histórico: valor, consumo e preço médio por unidade ao longo do tempo. */
  @Get('history/:providerId')
  history(
    @HouseholdId() householdId: string,
    @Param('providerId', ParseUUIDPipe) providerId: string,
  ) {
    return this.bills.history(householdId, providerId);
  }

  /** Decomposição da variação: quanto foi consumo, quanto foi tarifa. */
  @Get(':id/variance')
  variance(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('previousBillId', new ParseUUIDPipe({ optional: true })) previousBillId?: string,
  ) {
    return this.bills.compareBills(householdId, id, previousBillId);
  }

  @Post(':id/analyse')
  analyse(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.bills.analyseBill(householdId, id);
  }
}
