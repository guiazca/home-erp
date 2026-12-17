import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { cursorTake, pageSize, toCursorPage } from '../shared/cursor-page';
import { parseQrFiscal, type QrFiscal } from './qr-fiscal';

export type InboxActor = { userId: string; actor: 'HUMAN' | 'AI' };

export interface InboxSubmission {
  id: string;
  status: string;
  duplicate: boolean;
  warnings: string[];
}

/**
 * Pilha de documentos por rever (#231, ADR-0035). Um QR fiscal entra como PENDING
 * e só isso: nenhum movimento, despesa ou pagamento é criado aqui.
 */
@Injectable()
export class DocumentInboxService {
  constructor(private readonly prisma: PrismaService) {}

  /** Submete o texto de um QR. Um documento repetido devolve o registo existente. */
  async submitQr(householdId: string, actor: InboxActor, raw: string): Promise<InboxSubmission> {
    const parsed = parseQrFiscal(raw);
    if (!parsed.ok) throw new BadRequestException(parsed.errors);

    const contentHash = createHash('sha256').update(raw.trim()).digest('hex');
    const existing = await this.findByHash(householdId, contentHash);
    if (existing) return { id: existing.id, status: existing.status, duplicate: true, warnings: [] };

    const id = newId();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.documentInboxItem.create({
          data: {
            id,
            householdId,
            contentHash,
            ...toColumns(parsed.value),
            warnings: parsed.warnings,
            createdByUserId: actor.userId,
            createdByActor: actor.actor,
          },
        });
        await tx.auditEvent.create({
          data: {
            id: newId(),
            householdId,
            actorType: actor.actor,
            actorId: actor.userId,
            action: 'document_inbox.submitted',
            entityType: 'DocumentInboxItem',
            entityId: id,
          },
        });
      });
    } catch (error) {
      // Two submissions of the same document at once: the unique key keeps one of them.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await this.findByHash(householdId, contentHash);
        if (winner) return { id: winner.id, status: winner.status, duplicate: true, warnings: [] };
      }
      throw error;
    }
    return { id, status: 'PENDING', duplicate: false, warnings: parsed.warnings };
  }

  /** Página por cursor, só os pendentes do household. Um cursor de outro household devolve uma página vazia. */
  async list(householdId: string, opts: { cursor?: string | null; limit?: number } = {}) {
    const size = pageSize(opts.limit);
    if (opts.cursor) {
      const owned = await this.prisma.documentInboxItem.findFirst({
        where: { id: opts.cursor, householdId, status: 'PENDING' },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.documentInboxItem.findMany({
      where: { householdId, status: 'PENDING' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...cursorTake(size, opts.cursor),
    });
    const page = toCursorPage(rows, size);
    return {
      items: page.items.map((r) => ({
        id: r.id,
        status: r.status,
        source: r.source,
        documentType: r.documentType,
        documentStatus: r.documentStatus,
        documentDate: r.documentDate.toISOString().slice(0, 10),
        documentNumber: r.documentNumber,
        atcud: r.atcud,
        issuerNif: r.issuerNif,
        customerNif: r.customerNif,
        totalTaxes: r.totalTaxes.toString(),
        grossTotal: r.grossTotal.toString(),
        warnings: r.warnings,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
    };
  }

  private findByHash(householdId: string, contentHash: string) {
    return this.prisma.documentInboxItem.findUnique({
      where: { householdId_contentHash: { householdId, contentHash } },
      select: { id: true, status: true },
    });
  }
}

/** Campos do QR tal como se guardam: data como DATE, montantes como Decimal, sem texto bruto. */
function toColumns(q: QrFiscal) {
  const d = q.documentDate;
  return {
    issuerNif: q.issuerNif,
    customerNif: q.customerNif,
    documentType: q.documentType,
    documentStatus: q.documentStatus,
    documentDate: new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`),
    documentNumber: q.documentNumber,
    atcud: q.atcud,
    totalTaxes: q.totalTaxes,
    grossTotal: q.grossTotal,
    hashFour: q.hashFour,
    certificateNumber: q.certificateNumber,
  };
}
