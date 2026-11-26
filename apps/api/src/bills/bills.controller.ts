import { Body, Controller, Get, Logger, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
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
import { BillsService } from './bills.service';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { HouseholdId } from '../auth/session.guard';

const MONEY = /^-?\d{1,14}(\.\d{1,6})?$/;
const QUANTITY = /^-?\d{1,14}(\.\d{1,6})?$/;

export class BillLineDto {
  @IsString() @Length(1, 200) description!: string;
  @IsOptional() @IsString() @Length(1, 30) lineType?: string;
  @IsOptional() @Matches(QUANTITY) quantity?: string;
  @IsOptional() @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @Matches(/^-?\d{1,12}(\.\d{1,12})?$/) unitPrice?: string;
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

@Controller('bills')
export class BillsController {
  private readonly logger = new Logger(BillsController.name);

  constructor(
    private readonly bills: BillsService,
    private readonly contractAudit: ContractAuditService,
  ) {}

  @Post()
  async create(@HouseholdId() householdId: string, @Body() dto: CreateBillDto) {
    const bill = await this.bills.create(householdId, {
      ...dto,
      periodStart: new Date(dto.periodStart),
      periodEnd: new Date(dto.periodEnd),
      issueDate: new Date(dto.issueDate),
      dueDate: new Date(dto.dueDate),
    });
    // A new bill under a contract is a new fact: compare it right away.
    if (bill.contractId) {
      // The bill is saved: a failed comparison must not make the client save it
      // again. "Verificar agora" repeats it.
      await this.contractAudit.auditBill(householdId, bill.id, true).catch((error: unknown) => {
        this.logger.error(JSON.stringify({ msg: 'bill_audit_failed', billId: bill.id, error: (error as Error).name }));
      });
    }
    return bill;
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
