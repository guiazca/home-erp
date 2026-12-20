import { Body, Controller, Get, Logger, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsIn,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ImportsService } from './imports.service';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { IsOptionalNotNull } from '../shared/validation';

export class ColumnMappingDto {
  @IsString() @Length(1, 100) date!: string;
  @IsString() @Length(1, 100) description!: string;
  @IsOptional() @IsString() @Length(1, 100) amount?: string;
  @IsOptional() @IsString() @Length(1, 100) debit?: string;
  @IsOptional() @IsString() @Length(1, 100) credit?: string;
  @IsOptional() @IsString() @Length(1, 100) currency?: string;
  @IsOptional() @IsString() @Length(1, 100) externalId?: string;
  @IsOptional() @IsString() @Length(1, 100) reference?: string;
  @IsOptional() @IsEnum(['ISO', 'DMY', 'MDY'] as const) dateFormat?: 'ISO' | 'DMY' | 'MDY';
  @IsOptional() @IsEnum([',', '.'] as const) decimalSeparator?: ',' | '.';
}

/** Page of the history of imports, or of the lines of one batch (DE-12). */
export class ImportPageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsUUID() cursor?: string;
}

export class CreateImportDto {
  @IsUUID() accountId!: string;
  @IsString() @Length(1, 255) filename!: string;
  /** Texto do ficheiro, para clientes sem os bytes. Limitado a 1 MB pelo limite global de payload. */
  @IsOptional() @IsString() @Length(1, 1_000_000) content?: string;
  /**
   * Bytes originais em base64 (IMP-021), preferidos ao texto. Como o base64 cresce
   * cerca de um terço, cabem no limite global de 1 MB ficheiros de até ~750 KB.
   */
  @IsOptional() @IsString() @Length(1, 1_000_000) contentBase64?: string;
  /** Codificação com que o cliente leu os bytes; o servidor confirma o texto contra eles. */
  @IsOptional() @IsIn(['utf-8', 'windows-1252']) encoding?: 'utf-8' | 'windows-1252';

  @ValidateNested()
  @Type(() => ColumnMappingDto)
  mapping!: ColumnMappingDto;

  @IsOptional() @IsString() @Length(1, 60) adapter?: string;
}

export class SelectionDto {
  @IsUUID() recordId!: string;
  /** Required unless linkToTransactionId is given. */
  @IsOptional() @IsUUID() categoryId?: string;
  /** Link to an existing transaction instead of creating one. */
  @IsOptional() @IsUUID() linkToTransactionId?: string;
  /** Credit cards: what a positive line is. Never guessed; without it the line is ignored. */
  @IsOptionalNotNull() @IsEnum(['REFUND', 'PAYMENT'] as const) cardLine?: 'REFUND' | 'PAYMENT';
  /** A new payment: the account the money left and the statement it pays. */
  @IsOptionalNotNull() @IsUUID() paymentFromAccountId?: string;
  @IsOptionalNotNull() @IsUUID() statementId?: string;
  /** A payment above what is owed, or in advance: the excess becomes card credit. */
  @IsOptionalNotNull() @IsBoolean() allowExcess?: boolean;
  /** Benefit cards: a positive line is a top-up or the refund of a purchase. */
  @IsOptional() @IsEnum(['TOP_UP', 'REVERSAL'] as const) benefitKind?: 'TOP_UP' | 'REVERSAL';
  @IsOptional() @IsUUID() reversalOfTransactionId?: string;
  /** "This repeats an imported line and is another movement": overrides only that check; audited. */
  @IsOptional() @IsBoolean() separateMovement?: boolean;
  /** "This is not the payment or expense already recorded": overrides only those checks; audited. */
  @IsOptional() @IsBoolean() notRecordedMovement?: boolean;
}

export class ConfirmImportDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SelectionDto)
  selections!: SelectionDto[];
}

@Controller('imports')
export class ImportsController {
  private readonly logger = new Logger(ImportsController.name);

  constructor(
    private readonly imports: ImportsService,
    private readonly audit: ContractAuditService,
  ) {}

  @Get()
  list(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: ImportPageQuery) {
    return this.imports.list(householdId, auth, query);
  }

  /**
   * Analisa o ficheiro e devolve a pré-visualização.
   * NÃO cria transações — isso só acontece na confirmação.
   */
  @Post()
  async create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateImportDto) {
    await this.imports.assertAccountVisible(householdId, dto.accountId, auth);
    return this.imports.createBatch(householdId, dto);
  }

  @Get(':id/preview')
  async preview(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ImportPageQuery,
  ) {
    return this.imports.getPreview(householdId, id, auth, query);
  }

  @Post(':id/confirm')
  async confirm(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmImportDto,
  ) {
    await this.imports.assertBatchVisible(householdId, id, auth);
    const result = await this.imports.confirm(householdId, id, dto.selections, auth.userId);
    // Imported benefit reversals change debits that may have paid a bill (C7-C).
    const reversed = dto.selections.flatMap((s) => (s.reversalOfTransactionId ? [s.reversalOfTransactionId] : []));
    if (reversed.length > 0) {
      await this.audit.reauditAfterRefundChange(householdId, reversed).catch((error: unknown) => {
        this.logger.error(`re-audit after import failed: ${error instanceof Error ? error.message : 'unknown'}`);
      });
    }
    return result;
  }
}
