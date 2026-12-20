import { Body, Controller, Get, Logger, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  Max,
  MaxLength,
  Min,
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
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { BillAdjustmentsService } from '../contracts/bill-adjustments.service';
import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../shared/validation';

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
  @IsCivilDate() periodStart!: string;
  @IsCivilDate() periodEnd!: string;
  @IsCivilDate() issueDate!: string;
  @IsCivilDate() dueDate!: string;
  @Matches(MONEY) totalAmount!: string;
  @IsCurrencyCode() currency!: string;
  @IsOptional() @Matches(QUANTITY) previousReading?: string;
  @IsOptional() @Matches(QUANTITY) currentReading?: string;
  @IsOptional() @Matches(QUANTITY) consumption?: string;
  @IsOptional() @IsString() @Length(1, 20) consumptionUnit?: string;
  /** Leitura real ou estimada pelo fornecedor. Sem indicação fica desconhecida. */
  @IsOptional() @IsIn(['ACTUAL', 'ESTIMATED']) readingKind?: 'ACTUAL' | 'ESTIMATED';

  @IsOptional()
  @IsArray()
  // Without this, a list inside the list passed and failed later with a 500.
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BillLineDto)
  lines?: BillLineDto[];
}

export class BillAdjustmentDto {
  @IsIn(['REDUCTION', 'REOPENED']) kind!: 'REDUCTION' | 'REOPENED';
  @Matches(/^\d{1,14}(\.\d{1,6})?$/, { message: 'amount tem de ser um decimal positivo em string' }) amount!: string;
  @IsOptionalNotNull() @IsString() @MaxLength(500) note?: string;
}

export class BillListQuery {
  @IsOptional() @IsUUID() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

export class RevokeAdjustmentDto {
  @IsString() @Length(1, 500) reason!: string;
}

@Controller('bills')
export class BillsController {
  private readonly logger = new Logger(BillsController.name);

  constructor(
    private readonly bills: BillsService,
    private readonly contractAudit: ContractAuditService,
    private readonly adjustments: BillAdjustmentsService,
  ) {}

  @Post()
  async create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateBillDto) {
    const bill = await this.bills.create(householdId, {
      ...dto,
      periodStart: new Date(dto.periodStart),
      periodEnd: new Date(dto.periodEnd),
      issueDate: new Date(dto.issueDate),
      dueDate: new Date(dto.dueDate),
    }, auth.userId);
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

  /** How the bill stands, with money returned and what was decided about it. */
  @Get(':id/settlement')
  settlement(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.adjustments.detail(householdId, id);
  }

  @Post(':id/adjustments')
  async adjust(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BillAdjustmentDto,
  ) {
    const result = await this.adjustments.create(householdId, id, dto, auth.userId);
    await this.reaudit(householdId, id);
    return result;
  }

  @Post(':id/adjustments/:adjustmentId/revoke')
  async revokeAdjustment(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('adjustmentId', ParseUUIDPipe) adjustmentId: string,
    @Body() dto: RevokeAdjustmentDto,
  ) {
    const result = await this.adjustments.revoke(householdId, id, adjustmentId, dto.reason, auth.userId);
    await this.reaudit(householdId, id);
    return result;
  }

  /** The decision is saved either way; a failed re-audit is only logged. */
  private async reaudit(householdId: string, billId: string) {
    await this.contractAudit.auditBill(householdId, billId, true).catch((error: unknown) => {
      this.logger.error(JSON.stringify({ msg: 'bill_audit_failed', billId, error: (error as Error).name }));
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

  /** Lista paginada por cursor das faturas de um fornecedor (DE-12). */
  @Get('list/:providerId')
  list(
    @HouseholdId() householdId: string,
    @Param('providerId', ParseUUIDPipe) providerId: string,
    @Query() query: BillListQuery,
  ) {
    return this.bills.historyPage(householdId, providerId, query.cursor, query.limit);
  }

  /** Histórico de consumo normalizado por dia, com totais por ano e comparações (#285). */
  @Get('consumption/:providerId')
  consumption(
    @HouseholdId() householdId: string,
    @Param('providerId', ParseUUIDPipe) providerId: string,
  ) {
    return this.bills.consumptionSeries(householdId, providerId);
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
