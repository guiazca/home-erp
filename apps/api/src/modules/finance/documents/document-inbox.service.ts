import { formatIso } from '../../../shared/dates';
import { toMoneyString } from '../../../shared/money';
import { textOrCode } from '../../../shared/error-catalog';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { sha256Hex } from '../../../shared/hash';
import { pageSize, toCursorPage } from '../../../shared/cursor-page';
import { parseQrFiscal, type QrFiscal } from './qr-fiscal';
import { TransactionsService } from '../transactions/transactions.service';
import { insertProduct, productCreateData, type ProductInput } from '../warranties/warranties.service';
import { auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** The Portuguese tax QR has no currency field: its totals are always in euros. */
const DOCUMENT_CURRENCY = 'EUR';

export type InboxActor = { userId: string; actor: 'HUMAN' | 'AI' };

export interface InboxSubmission {
  id: string;
  status: string;
  duplicate: boolean;
  warnings: string[];
}

/**
 * Pilha de documentos por rever (#231, ADR-0037). Um QR fiscal entra como PENDING
 * e só isso: nenhum movimento, despesa ou pagamento é criado aqui.
 */
@Injectable()
export class DocumentInboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionsService,
  ) {}

  /** Submete o texto de um QR. Um documento repetido devolve o registo existente. */
  async submitQr(householdId: string, actor: InboxActor, raw: string): Promise<InboxSubmission> {
    const parsed = parseQrFiscal(raw);
    if (!parsed.ok)
      throw new BadRequestException({ messageCode: 'QR_FISCAL_INVALID', messageParams: { details: parsed.errors.join(' ') } });

    const contentHash = sha256Hex(raw.trim());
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
            ...auditStamp(),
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
    // Keyset on (createdAt, id): the cursor row is looked up in the household alone, so reviewing it
    // meanwhile does not end the list (senior review 01b FIN-49).
    let keyset: Prisma.DocumentInboxItemWhereInput = {};
    if (opts.cursor) {
      const cursorRow = await this.prisma.documentInboxItem.findFirst({
        where: { id: opts.cursor, householdId },
        select: { id: true, createdAt: true },
      });
      if (!cursorRow) return { items: [], nextCursor: null };
      keyset = {
        OR: [{ createdAt: { lt: cursorRow.createdAt } }, { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } }],
      };
    }
    const rows = await this.prisma.documentInboxItem.findMany({
      where: { householdId, status: 'PENDING', ...keyset },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: size + 1,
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

  /**
   * Aprovação humana (ADR-0038): cria UMA despesa a partir do documento, com a conta ou o
   * cartão e a categoria escolhidos pelo utilizador. Só um documento
   * pendente é aprovado: repetir a aprovação responde que já foi revisto, sem criar outra.
   */
  async approve(
    householdId: string,
    actor: InboxActor,
    id: string,
    input: {
      accountId?: string;
      cardId?: string;
      categoryId: string;
      currency: string;
      /** The document is this movement, already recorded: nothing new is booked. */
      linkToTransactionId?: string;
      /** The person saw the similar movements and says this is another expense. */
      separateMovement?: boolean;
      /** Durable products of this purchase, registered with the expense in the same commit. */
      products?: ProductInput[];
    },
  ): Promise<{ transactionId: string; productIds: string[] }> {
    const item = await this.prisma.documentInboxItem.findFirst({
      where: { id, householdId, status: 'PENDING' },
    });
    if (!item) throw new NotFoundException({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    // Only a valid, positive, non-cancelled invoice becomes an expense. A credit note is a refund,
    // a cancelled document owes nothing, and a non-positive total would post with the wrong sign
    // (senior review FIN-43). Owner decision: the rule is strict until he says otherwise.
    if (item.documentType === 'NC' || item.documentStatus === 'A' || item.grossTotal.lessThanOrEqualTo(0)) {
      throw new BadRequestException({ messageCode: 'DOCUMENT_NOT_APPROVABLE' });
    }
    // The totals of the Portuguese tax QR are in euros. In another currency the same number would be
    // recorded as another amount (senior review WEB-06-02).
    if (input.currency.toUpperCase() !== DOCUMENT_CURRENCY) {
      throw new BadRequestException({ messageCode: 'DOCUMENT_CURRENCY_FIXED', messageParams: { currency: DOCUMENT_CURRENCY } });
    }

    // One transaction: the document leaves PENDING, the expense and the audit commit together, or none
    // does (FIN-30). A rejection or a second approval meanwhile makes the state change match nothing.
    const created = await this.prisma.$transaction(async (tx) => {
      const moved = await tx.documentInboxItem.updateMany({
        where: { id, householdId, status: 'PENDING' },
        data: { status: 'IMPORTED' },
      });
      if (moved.count === 0) throw new ConflictException({ messageCode: 'DOCUMENT_STATE_CHANGED_DURING_IMPORT' });

      // The bank statement may have brought this purchase already (financial audit, FIN-007).
      // A refusal here rolls the state change back with everything else.
      const similar = input.separateMovement ? [] : await this.findSimilar(tx, householdId, item, input);
      if (input.linkToTransactionId) {
        if (!similar.some((m) => m.id === input.linkToTransactionId)) {
          throw new BadRequestException({ messageCode: 'DOCUMENT_LINK_NOT_SIMILAR' });
        }
        const productIds = await this.registerProducts(tx, householdId, input.linkToTransactionId, item, input.products, actor.userId);
        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: actor.actor,
            actorId: actor.userId,
            action: 'document_inbox.linked',
            entityType: 'DocumentInboxItem',
            entityId: id,
            correlationId: input.linkToTransactionId,
          },
        });
        return { id: input.linkToTransactionId, productIds };
      }
      if (similar.length > 0) throw new ConflictException({ messageCode: 'DOCUMENT_SIMILAR_MOVEMENT' });

      const expense = await this.transactions.createExpenseInTx(
        tx,
        householdId,
        {
          accountId: input.accountId,
          cardId: input.cardId,
          categoryId: input.categoryId,
          amount: item.grossTotal.toString(),
          currency: DOCUMENT_CURRENCY,
          date: item.documentDate,
          description: textOrCode('DOCUMENT_EXPENSE_DESCRIPTION', { number: item.documentNumber }),
          idempotencyKey: `inbox-${id}`,
        },
        actor.userId,
      );

      const productIds = await this.registerProducts(tx, householdId, expense.id, item, input.products, actor.userId);

      // correlationId liga o documento ao movimento criado (sem alterar o esquema).
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actor.actor,
          actorId: actor.userId,
          action: 'document_inbox.imported',
          entityType: 'DocumentInboxItem',
          entityId: id,
          correlationId: expense.id,
        },
      });
      return { id: expense.id, productIds };
    });
    return { transactionId: created.id, productIds: created.productIds };
  }

  /**
   * Registers the products the person chose at approval. The purchase date defaults to the
   * document's date; every product is checked like a product created by hand. Returns their ids.
   */
  private async registerProducts(
    tx: Prisma.TransactionClient,
    householdId: string,
    transactionId: string,
    item: { documentDate: Date },
    products: ProductInput[] | undefined,
    actorId: string | undefined,
  ): Promise<string[]> {
    const ids: string[] = [];
    if (!products?.length) return ids;
    const now = new Date();
    const purchaseDate = formatIso(item.documentDate);
    for (const product of products) {
      const data = productCreateData(householdId, { ...product, transactionId, purchaseDate: product.purchaseDate ?? purchaseDate }, now);
      await insertProduct(tx, data, actorId);
      ids.push(data.id);
    }
    return ids;
  }

  /** Movements of the chosen account or card that may already be this document. */
  async similar(householdId: string, id: string, source: { accountId?: string; cardId?: string }) {
    const item = await this.prisma.documentInboxItem.findFirst({ where: { id, householdId, status: 'PENDING' } });
    if (!item) throw new NotFoundException({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
    return this.findSimilar(this.prisma, householdId, item, source);
  }

  /** Same amount within three days, and not yet the movement of another document. */
  private async findSimilar(
    client: Prisma.TransactionClient,
    householdId: string,
    item: { grossTotal: Prisma.Decimal; documentDate: Date },
    source: { accountId?: string; cardId?: string },
  ): Promise<Array<{ id: string; date: string; description: string; amount: string }>> {
    const accountId = source.cardId
      ? (await client.card.findFirst({ where: { id: source.cardId, householdId }, select: { accountId: true } }))?.accountId
      : source.accountId;
    if (!accountId) return [];
    const day = 86_400_000;
    const rows = await client.transaction.findMany({
      where: {
        householdId,
        kind: 'EXPENSE',
        status: COUNTED_STATUS,
        date: {
          gte: new Date(item.documentDate.getTime() - 3 * day),
          lte: new Date(item.documentDate.getTime() + 3 * day),
        },
        postings: { some: { accountId, amount: item.grossTotal.negated() } },
      },
      select: { id: true, date: true, description: true },
      orderBy: { date: 'asc' },
    });
    if (rows.length === 0) return [];
    const taken = await client.auditEvent.findMany({
      where: {
        householdId,
        action: { in: ['document_inbox.imported', 'document_inbox.linked'] },
        correlationId: { in: rows.map((r) => r.id) },
      },
      select: { correlationId: true },
    });
    const takenIds = new Set(taken.map((e) => e.correlationId));
    return rows
      .filter((r) => !takenIds.has(r.id))
      .map((r) => ({ id: r.id, date: formatIso(r.date), description: r.description, amount: toMoneyString(item.grossTotal.toString()) }));
  }

  /** Rejeição humana: o documento sai da pilha e não cria nada nas finanças. */
  async reject(householdId: string, actor: InboxActor, id: string): Promise<{ id: string; status: string }> {
    // The state change and its audit commit together (FIN-30).
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.documentInboxItem.updateMany({
        where: { id, householdId, status: 'PENDING' },
        data: { status: 'REJECTED' },
      });
      if (moved.count === 0) throw new NotFoundException({ messageCode: 'DOCUMENT_NOT_FOUND_OR_REVIEWED' });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actor.actor,
          actorId: actor.userId,
          action: 'document_inbox.rejected',
          entityType: 'DocumentInboxItem',
          entityId: id,
        },
      });
    });
    return { id, status: 'REJECTED' };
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
