import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, ArrayMaxSize, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { MAX_PRODUCT_NAME_LENGTH, WARRANTY_KINDS, type WarrantyKindValue } from '../warranties/warranties.service';
import { IsCurrencyCode } from '../../../shared/validation';
import { DocumentInboxService } from './document-inbox.service';
import { TransactionsService } from '../transactions/transactions.service';
import { ApiSubmitInboxAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { UUID_RE } from '../../../shared/id';

class ApproveWarrantyDto {
  @IsIn([...WARRANTY_KINDS]) kind!: WarrantyKindValue;
  @IsString() @Length(10, 10) startDate!: string;
  @IsString() @Length(10, 10) endDate!: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string | null;
}

class ApproveProductDto {
  @IsString() @MaxLength(MAX_PRODUCT_NAME_LENGTH) name!: string;
  @IsOptional() @IsString() @MaxLength(100) brand?: string | null;
  @IsOptional() @IsString() @MaxLength(100) model?: string | null;
  @IsOptional() @IsString() @Length(10, 10) purchaseDate?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ApproveWarrantyDto)
  warranties!: ApproveWarrantyDto[];
}

export class ApproveDocumentDto {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() cardId?: string;
  @IsUUID() categoryId!: string;
  @IsCurrencyCode() currency!: string;
  @IsOptional() @IsUUID() linkToTransactionId?: string;
  @IsOptional() @IsBoolean() separateMovement?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ApproveProductDto)
  products?: ApproveProductDto[];
}

export class SimilarMovementsQuery {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() cardId?: string;
}

export class SubmitQrDto {
  /** Texto lido do QR fiscal (campos CODE:valor separados por `*`). */
  @IsString() @Length(1, 2000) raw!: string;
}

@Controller('finance/documents/inbox')
export class DocumentInboxController {
  constructor(
    private readonly inbox: DocumentInboxService,
    private readonly transactions: TransactionsService,
  ) {}

  /** Pendentes de revisão. Só sessões do browser: a credencial de submissão não lê a pilha. */
  @Get()
  list(@HouseholdId() householdId: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    if (cursor && !UUID_RE.test(cursor)) return { items: [], nextCursor: null };
    const parsedLimit = Number(limit);
    return this.inbox.list(householdId, {
      cursor: cursor || undefined,
      limit: Number.isInteger(parsedLimit) && parsedLimit >= 1 ? parsedLimit : undefined,
    });
  }

  @Get(':id/similar')
  async similar(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id') id: string,
    @Query() source: SimilarMovementsQuery,
  ) {
    if (!UUID_RE.test(id)) throw new NotFoundException({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    if (!!source.accountId === !!source.cardId) {
      throw new BadRequestException({ messageCode: 'DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE' });
    }
    await this.transactions.assertPaymentSourcesVisible(householdId, source, auth);
    return this.inbox.similar(householdId, id, source);
  }

  /**
   * Aprovação humana: cria a despesa escolhida pelo utilizador. Não tem ApiSubmitInboxAllowed,
   * por isso uma credencial de IA nunca chega aqui (ADR-0038).
   */
  @Post(':id/approve')
  async approve(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id') id: string,
    @Body() dto: ApproveDocumentDto,
  ) {
    if (!UUID_RE.test(id)) throw new NotFoundException({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    if (!!dto.accountId === !!dto.cardId) {
      throw new BadRequestException({ messageCode: 'DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE' });
    }
    await this.transactions.assertPaymentSourcesVisible(householdId, dto, auth);
    return this.inbox.approve(householdId, { userId: auth.userId, actor: 'HUMAN' }, id, dto);
  }

  /** Rejeição humana: sai da pilha, sem efeito nas finanças. */
  @Post(':id/reject')
  reject(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id') id: string) {
    if (!UUID_RE.test(id)) throw new NotFoundException({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    return this.inbox.reject(householdId, { userId: auth.userId, actor: 'HUMAN' }, id);
  }

  /** Único ponto de escrita que a credencial de submissão pode chamar (ADR-0037). */
  @Post('qr')
  @ApiSubmitInboxAllowed()
  submitQr(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: SubmitQrDto) {
    if (typeof dto.raw !== 'string') throw new BadRequestException({ messageCode: 'DOCUMENT_QR_TEXT_REQUIRED' });
    return this.inbox.submitQr(
      householdId,
      {
        userId: auth.userId,
        actor: auth.apiReadOnly ? 'AI' : 'HUMAN',
      },
      dto.raw,
    );
  }
}
