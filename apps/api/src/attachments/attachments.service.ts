import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_PORT, type StoragePort } from '../storage/storage.port';
import { newId } from '../shared/id';
import { MAX_ATTACHMENT_BYTES, detectAttachmentType } from './attachment-types';

/** Quem é o dono do anexo: um contrato ou uma fatura, sempre da mesma casa. */
export type AttachmentTarget = { contractId: string } | { billId: string };

export interface AttachmentUpload {
  bytes: Buffer;
  filename: string;
  /** Tipo que o cliente declara; tem de coincidir com o conteúdo. */
  declaredType: string;
  label?: string;
}

/**
 * Anexos de documentos originais. O ficheiro é guardado com chave física gerada pelo
 * servidor, com hash e tipo real. Nunca é alterado nem apagado por este módulo, e
 * nenhum conteúdo nem nome de ficheiro vai para os logs.
 */
@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
  ) {}

  async attach(householdId: string, target: AttachmentTarget, upload: AttachmentUpload, actorId?: string) {
    const { bytes } = upload;
    if (bytes.length === 0) throw new BadRequestException({ message: 'O ficheiro está vazio.', messageCode: 'ATTACHMENT_EMPTY' });
    if (bytes.length > MAX_ATTACHMENT_BYTES) {
      throw new PayloadTooLargeException({ message: `O ficheiro tem no máximo ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`, messageCode: 'ATTACHMENT_TOO_LARGE', messageParams: { megabytes: MAX_ATTACHMENT_BYTES / (1024 * 1024) } });
    }
    const detected = detectAttachmentType(bytes);
    if (!detected) throw new BadRequestException({ message: 'O ficheiro não é um PDF, PNG ou JPEG.', messageCode: 'ATTACHMENT_TYPE_NOT_ALLOWED' });
    if (upload.declaredType !== detected) {
      throw new BadRequestException({ message: 'O conteúdo do ficheiro não corresponde ao tipo indicado.', messageCode: 'ATTACHMENT_CONTENT_TYPE_MISMATCH' });
    }

    const parentId = await this.parentId(householdId, target);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const fileId = newId();
    const attachmentId = newId();
    // Chave física própria, nunca derivada do nome enviado (invariante I10).
    const storageKey = newId();
    await this.storage.put(householdId, storageKey, bytes);

    const label = upload.label?.trim() || null;
    try {
      await this.saveRecords(householdId, target, parentId, { fileId, attachmentId, storageKey, bytes, detected, sha256, filename: upload.filename, label, actorId });
    } catch (error) {
      // The row was not written, so nothing points at this blob: remove it now rather than
      // leave it for the daily orphan collector. A failed removal is left to that collector.
      await this.storage.delete(householdId, storageKey).catch(() => undefined);
      throw error;
    }
    return { id: attachmentId, mimeType: detected, sizeBytes: bytes.length, sha256, label, createdAt: new Date().toISOString() };
  }

  private async saveRecords(
    householdId: string,
    target: AttachmentTarget,
    parentId: string,
    r: {
      fileId: string;
      attachmentId: string;
      storageKey: string;
      bytes: Buffer;
      detected: string;
      sha256: string;
      filename: string;
      label: string | null;
      actorId?: string;
    },
  ): Promise<void> {
    const { fileId, attachmentId, storageKey, bytes, detected, sha256, label, actorId } = r;
    await this.prisma.$transaction(async (tx) => {
      await tx.fileObject.create({
        data: {
          id: fileId,
          householdId,
          storageKey,
          originalName: r.filename,
          mimeDeclared: detected,
          mimeDetected: detected,
          sizeBytes: bytes.length,
          sha256,
        },
      });
      await tx.attachment.create({
        data: {
          id: attachmentId,
          fileId,
          label,
          ...('contractId' in target ? { contractId: parentId } : { billId: parentId }),
        },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'attachment.added',
          entityType: 'contractId' in target ? 'Contract' : 'Bill',
          entityId: parentId,
          reason: `attachment=${attachmentId} ${detected} ${bytes.length} bytes sha256=${sha256}`,
        },
      });
    });
  }

  /** Anexos de um contrato ou de uma fatura, só metadados. */
  async list(householdId: string, target: AttachmentTarget) {
    const parentId = await this.parentId(householdId, target);
    const rows = await this.prisma.attachment.findMany({
      where: { ...('contractId' in target ? { contractId: parentId } : { billId: parentId }), file: { householdId } },
      include: { file: { select: { originalName: true, mimeDetected: true, sizeBytes: true, sha256: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      originalName: row.file.originalName,
      mimeType: row.file.mimeDetected,
      sizeBytes: row.file.sizeBytes,
      sha256: row.file.sha256,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * Bytes de um anexo, depois de confirmar o hash. Um ficheiro que não confere com o
   * registo de integridade não é entregue.
   */
  async download(householdId: string, attachmentId: string) {
    const row = await this.prisma.attachment.findFirst({
      where: { id: attachmentId, file: { householdId } },
      include: { file: true },
    });
    if (!row) throw new NotFoundException({ message: 'Anexo não encontrado.', messageCode: 'ATTACHMENT_NOT_FOUND' });

    let bytes: Buffer;
    try {
      bytes = await this.storage.get(householdId, row.file.storageKey);
    } catch {
      throw new InternalServerErrorException({ message: 'Ficheiro em falta no armazenamento.', messageCode: 'ATTACHMENT_FILE_MISSING' });
    }
    if (createHash('sha256').update(bytes).digest('hex') !== row.file.sha256) {
      throw new InternalServerErrorException({ message: 'O ficheiro não confere com o registo de integridade.', messageCode: 'ATTACHMENT_INTEGRITY_MISMATCH' });
    }
    return {
      bytes,
      mimeType: row.file.mimeDetected ?? row.file.mimeDeclared,
      filename: row.file.originalName,
    };
  }

  /** Confirma que o contrato ou a fatura é da casa. Sem isto, nenhum anexo é lido nem criado. */
  private async parentId(householdId: string, target: AttachmentTarget): Promise<string> {
    if ('contractId' in target) {
      const contract = await this.prisma.contract.findFirst({ where: { id: target.contractId, householdId }, select: { id: true } });
      if (!contract) throw new NotFoundException({ message: 'Contrato não encontrado.', messageCode: 'ATTACHMENT_CONTRACT_NOT_FOUND' });
      return contract.id;
    }
    const bill = await this.prisma.bill.findFirst({ where: { id: target.billId, householdId }, select: { id: true } });
    if (!bill) throw new NotFoundException({ message: 'Fatura não encontrada.', messageCode: 'ATTACHMENT_BILL_NOT_FOUND' });
    return bill.id;
  }
}
