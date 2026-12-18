import { BadRequestException, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { DocumentInboxService } from './document-inbox.service';
import { ApiSubmitInboxAllowed, Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { UUID_RE } from '../shared/id';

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

  /** Único ponto de escrita que a credencial de submissão pode chamar (ADR-0037). */
  @Post('qr')
  @ApiSubmitInboxAllowed()
  submitQr(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: SubmitQrDto) {
    if (typeof dto.raw !== 'string') throw new BadRequestException('O texto do QR é obrigatório.');
    return this.inbox.submitQr(householdId, {
      userId: auth.userId,
      actor: auth.apiReadOnly ? 'AI' : 'HUMAN',
    }, dto.raw);
  }
}
