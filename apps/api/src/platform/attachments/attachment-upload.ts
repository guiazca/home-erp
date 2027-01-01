import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { AttachmentUpload } from './attachments.service';

/**
 * Corpo binário do pedido: o parser `raw` de `main.ts` só lê os tipos aceites, e o
 * cliente indica o nome do ficheiro em `X-File-Name` (codificado em URL).
 */
export function toUpload(
  body: unknown,
  contentType: string | undefined,
  encodedName: string | undefined,
  label?: string,
): AttachmentUpload {
  if (!Buffer.isBuffer(body)) {
    throw new UnsupportedMediaTypeException({ messageCode: 'ATTACHMENT_BINARY_BODY_REQUIRED' });
  }
  // A query that repeats `label` arrives as a list: refused here, not as a server error (senior review, 02 L1-09).
  if (label !== undefined && typeof label !== 'string') {
    throw new BadRequestException({ messageCode: 'ATTACHMENT_LABEL_INVALID' });
  }
  let filename: string;
  try {
    filename = decodeURIComponent(encodedName ?? '').trim();
  } catch {
    throw new BadRequestException({ messageCode: 'ATTACHMENT_FILENAME_ENCODING' });
  }
  if (filename.length < 1 || filename.length > 255) {
    throw new BadRequestException({ messageCode: 'ATTACHMENT_FILENAME_REQUIRED' });
  }
  if (label !== undefined && label.length > 200) throw new BadRequestException({ messageCode: 'ATTACHMENT_LABEL_TOO_LONG' });
  return {
    bytes: body,
    filename,
    declaredType: (contentType ?? '').split(';')[0]!.trim().toLowerCase(),
    label,
  };
}
