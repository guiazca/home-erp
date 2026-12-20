import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { IsCurrencyCode } from '../shared/validation';
import { DocumentInboxService } from './document-inbox.service';
import { ApiSubmitInboxAllowed, Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { UUID_RE } from '../shared/id';

export class ApproveDocumentDto {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() cardId?: string;
  @IsUUID() categoryId!: string;
  @IsCurrencyCode() currency!: string;
}

export class SubmitQrDto {
  /** Texto lido do QR fiscal (campos CODE:valor separados por `*`). */
  @IsString() @Length(1, 2000) raw!: string;
}

@Controller('documents/inbox')
export class DocumentInboxController {
  constructor(private readonly inbox: DocumentInboxService) {}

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

  /**
   * Aprovação humana: cria a despesa escolhida pelo utilizador. Não tem ApiSubmitInboxAllowed,
   * por isso uma credencial de IA nunca chega aqui (ADR-0038).
   */
  @Post(':id/approve')
  approve(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id') id: string,
    @Body() dto: ApproveDocumentDto,
  ) {
    if (!UUID_RE.test(id)) throw new NotFoundException({ message: 'Documento não encontrado ou já revisto.', messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    if (!!dto.accountId === !!dto.cardId) {
      throw new BadRequestException({ message: 'Indique uma conta ou um cartão, não ambos.', messageCode: 'DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE' });
    }
    return this.inbox.approve(householdId, { userId: auth.userId, actor: 'HUMAN' }, id, dto);
  }

  /** Rejeição humana: sai da pilha, sem efeito nas finanças. */
  @Post(':id/reject')
  reject(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id') id: string) {
    if (!UUID_RE.test(id)) throw new NotFoundException({ message: 'Documento não encontrado ou já revisto.', messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    return this.inbox.reject(householdId, { userId: auth.userId, actor: 'HUMAN' }, id);
  }

  /** Único ponto de escrita que a credencial de submissão pode chamar (ADR-0037). */
  @Post('qr')
  @ApiSubmitInboxAllowed()
  submitQr(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: SubmitQrDto) {
    if (typeof dto.raw !== 'string') throw new BadRequestException({ message: 'O texto do QR é obrigatório.', messageCode: 'DOCUMENT_QR_TEXT_REQUIRED' });
    return this.inbox.submitQr(householdId, {
      userId: auth.userId,
      actor: auth.apiReadOnly ? 'AI' : 'HUMAN',
    }, dto.raw);
  }
}
