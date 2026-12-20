import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { AttachmentsService, type AttachmentTarget, type AttachmentUpload } from './attachments.service';

/**
 * Corpo binário do pedido: o parser `raw` de `main.ts` só lê os tipos aceites, e o
 * cliente indica o nome do ficheiro em `X-File-Name` (codificado em URL).
 */
function toUpload(body: unknown, contentType: string | undefined, encodedName: string | undefined, label?: string): AttachmentUpload {
  if (!Buffer.isBuffer(body)) {
    throw new UnsupportedMediaTypeException({ message: 'Envie o ficheiro como corpo binário: PDF, PNG ou JPEG.', messageCode: 'ATTACHMENT_BINARY_BODY_REQUIRED' });
  }
  let filename: string;
  try {
    filename = decodeURIComponent(encodedName ?? '').trim();
  } catch {
    throw new BadRequestException({ message: 'O nome do ficheiro não está bem codificado.', messageCode: 'ATTACHMENT_FILENAME_ENCODING' });
  }
  if (filename.length < 1 || filename.length > 255) {
    throw new BadRequestException({ message: 'Indique o nome do ficheiro em X-File-Name (1 a 255 caracteres).', messageCode: 'ATTACHMENT_FILENAME_REQUIRED' });
  }
  if (label !== undefined && label.length > 200) throw new BadRequestException({ message: 'A descrição tem no máximo 200 caracteres.', messageCode: 'ATTACHMENT_LABEL_TOO_LONG' });
  return {
    bytes: body,
    filename,
    declaredType: (contentType ?? '').split(';')[0]!.trim().toLowerCase(),
    label,
  };
}

@Controller()
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Post('contracts/:id/attachments')
  uploadToContract(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('content-type') contentType: string | undefined,
    @Headers('x-file-name') fileName: string | undefined,
    @Query('label') label: string | undefined,
    @Body() body: unknown,
  ) {
    return this.attachments.attach(householdId, { contractId: id }, toUpload(body, contentType, fileName, label), auth.userId);
  }

  @Post('bills/:id/attachments')
  uploadToBill(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('content-type') contentType: string | undefined,
    @Headers('x-file-name') fileName: string | undefined,
    @Query('label') label: string | undefined,
    @Body() body: unknown,
  ) {
    return this.attachments.attach(householdId, { billId: id }, toUpload(body, contentType, fileName, label), auth.userId);
  }

  /** Lista de anexos de um contrato ou de uma fatura: exatamente um dos dois. */
  @Get('attachments')
  list(
    @HouseholdId() householdId: string,
    @Query('contractId') contractId: string | undefined,
    @Query('billId') billId: string | undefined,
  ) {
    return this.attachments.list(householdId, this.target(contractId, billId));
  }

  @Get('attachments/:id/download')
  async download(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.attachments.download(householdId, id);
    res.set({
      'Content-Type': file.mimeType,
      // Sempre como transferência: o navegador nunca interpreta o ficheiro como página.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      'Content-Length': String(file.bytes.length),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(file.bytes);
  }

  private target(contractId: string | undefined, billId: string | undefined): AttachmentTarget {
    const ids = [contractId, billId].filter((v) => v !== undefined);
    if (ids.length !== 1) throw new BadRequestException({ message: 'Indique contractId ou billId, exatamente um.', messageCode: 'ATTACHMENT_OWNER_REQUIRED' });
    const id = ids[0]!;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new BadRequestException({ message: 'Identificador inválido.', messageCode: 'ATTACHMENT_ID_INVALID' });
    }
    return contractId !== undefined ? { contractId } : { billId: billId! };
  }
}
