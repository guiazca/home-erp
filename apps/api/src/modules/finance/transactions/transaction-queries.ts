import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { cursorTake, toCursorPage } from '../../../shared/cursor-page';
import { formatIso } from '../../../shared/dates';
import { add, toMoneyString } from '../../../shared/money';
import { hiddenAccountIds, noHiddenPostings, type Viewer } from '../../../platform/visibility/holder-visibility';
import { likeLiteral } from '../../../shared/like';
import { transferLegs } from '../../../shared/transfer-legs';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** Reading movements: the listing and the checks of what a viewer may see. */
export class TransactionQueries {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Movimento de outro agregado, ou inexistente, é 404. Com visibilidade global
   * (ADR-0050) nenhum movimento do agregado fica oculto, por isso o teste de
   * pertença ao agregado tem de acontecer aqui e não só no filtro por titular.
   */
  async assertVisible(householdId: string, transactionId: string, viewer: Viewer): Promise<void> {
    const owned = await this.prisma.transaction.count({ where: { id: transactionId, householdId } });
    if (owned === 0) throw new NotFoundException({ messageCode: 'TRANSACTION_MOVEMENT_NOT_FOUND' });
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    if (hidden.length === 0) return;
    const touched = await this.prisma.posting.count({
      where: { transactionId, transaction: { householdId }, accountId: { in: hidden } },
    });
    if (touched > 0) throw new NotFoundException({ messageCode: 'TRANSACTION_MOVEMENT_NOT_FOUND' });
  }

  /** Contas usadas numa escrita (conta, cartão, origem, destino): todas visíveis (ADR-0050). */
  async assertPaymentSourcesVisible(
    householdId: string,
    src: { accountId?: string; cardId?: string; fromAccountId?: string; toAccountId?: string },
    viewer: Viewer,
  ): Promise<void> {
    const ids = [src.accountId, src.fromAccountId, src.toAccountId];
    if (src.cardId) {
      const card = await this.prisma.card.findFirst({ where: { id: src.cardId, householdId }, select: { accountId: true } });
      if (card) ids.push(card.accountId);
    }
    await this.assertAccountsVisible(householdId, ids, viewer);
  }

  async assertAccountsVisible(householdId: string, accountIds: Array<string | undefined>, viewer: Viewer): Promise<void> {
    const ids = accountIds.filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    const hidden = new Set(await hiddenAccountIds(this.prisma, householdId, viewer));
    if (ids.some((id) => hidden.has(id))) throw new NotFoundException({ messageCode: 'TRANSACTION_ACCOUNT_NOT_FOUND' });
  }

  async list(
    householdId: string,
    viewer: Viewer,
    filters: {
      from?: Date;
      to?: Date;
      /** Only movements bought by this day: an installment by its purchase date, anything else by its date. */
      purchasedTo?: Date;
      accountId?: string;
      categoryId?: string;
      holderPersonId?: string;
      responsiblePersonId?: string;
      kind?: string;
      search?: string;
      currency?: string;
      excludeReversals?: boolean;
      limit?: number;
      cursor?: string;
    },
  ) {
    const limit = Math.min(filters.limit ?? 50, 200);
    // Movements that touch an account the viewer cannot see are not listed at all (ADR-0050).
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);

    const where: Prisma.TransactionWhereInput = {
      householdId,
      status: COUNTED_STATUS,
      AND: [
        noHiddenPostings(hidden),
        ...(filters.currency ? [{ postings: { some: { currency: filters.currency } } }] : []),
        ...(filters.excludeReversals ? [{ reversalOfId: null }] : []),
      ],
      ...(filters.responsiblePersonId ? { responsiblePersonId: filters.responsiblePersonId } : {}),
      ...(filters.from || filters.to
        ? { date: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
        : {}),
      ...(filters.purchasedTo
        ? {
            OR: [
              { installment: { is: null }, date: { lte: filters.purchasedTo } },
              { installment: { plan: { purchaseDate: { lte: filters.purchasedTo } } } },
            ],
          }
        : {}),
      ...(filters.kind ? { kind: filters.kind as Prisma.EnumTransactionKindFilter } : {}),
      ...(filters.search ? { description: { contains: likeLiteral(filters.search), mode: 'insensitive' } } : {}),
      ...(filters.accountId || filters.categoryId || filters.holderPersonId
        ? {
            postings: {
              some: {
                ...(filters.accountId ? { accountId: filters.accountId } : {}),
                // Person filter is a view filter only: the account owner (never access control).
                ...(filters.holderPersonId ? { account: { holderPersonId: filters.holderPersonId } } : {}),
                ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
              },
            },
          }
        : {}),
    };

    // The cursor only marks a position. It must be a row of this household: the
    // position of any other row would show where it sorts among the caller's rows.
    if (filters.cursor) {
      const owned = await this.prisma.transaction.findFirst({
        where: { id: filters.cursor, householdId },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }

    const rows = await this.prisma.transaction.findMany({
      // The cursor row may have left the filter since the previous page (cancelled,
      // recategorized). It stays in the query so that `skip: 1` drops it, not the next row.
      where: filters.cursor ? { householdId, OR: [where, { id: filters.cursor }] } : where,
      include: {
        postings: {
          include: {
            account: { select: { id: true, name: true, kind: true, currency: true } },
            category: { select: { id: true, name: true, type: true } },
          },
        },
        merchant: { select: { name: true } },
        // An active pair whose result this movement is (FIN-019).
        pairsAsTransfer: { where: { reversedAt: null }, select: { id: true } },
        installment: {
          include: { plan: { select: { id: true, installmentCount: true, description: true, purchaseDate: true } } },
        },
        refundsReceived: { where: { unlinkedAt: null }, select: { amount: true } },
        refundsGiven: { where: { unlinkedAt: null }, select: { amount: true } },
        _count: { select: { refundsReceived: true, refundsGiven: true } },
      },
      // `id` makes the order total. Without it the cursor skips and repeats tied
      // rows, and Prisma pages in memory instead of sending a LIMIT.
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      ...cursorTake(limit, filters.cursor),
    });

    const page = toCursorPage(rows, limit);
    return { items: page.items.map((t) => this.presentTransaction(t)), nextCursor: page.nextCursor };
  }

  private presentTransaction(t: {
    id: string;
    kind: string;
    status: string;
    description: string;
    date: Date;
    merchant: { name: string } | null;
    installment: { sequence: number; plan: { id: string; installmentCount: number; description: string; purchaseDate: Date } } | null;
    reversalOfId?: string | null;
    responsiblePersonId?: string | null;
    pairsAsTransfer?: { id: string }[];
    refundsReceived: { amount: Prisma.Decimal }[];
    refundsGiven: { amount: Prisma.Decimal }[];
    _count: { refundsReceived: number; refundsGiven: number };
    postings: Array<{
      amount: Prisma.Decimal;
      currency: string;
      account: { id: string; name: string; kind: string; currency: string } | null;
      category: { id: string; name: string; type: string } | null;
    }>;
  }) {
    // A transfer shows the capital sent. Its only category line is the fee's,
    // which is neither the amount nor the category of the transfer (D15).
    const legs = t.kind === 'TRANSFER' ? transferLegs(t.postings) : undefined;
    const categoryPosting = legs ? undefined : t.postings.find((p) => p.category);
    // Capital lines first, so each account is listed with what it sent or received.
    const accountPostings = [legs?.sent, legs?.received, ...t.postings].filter((p): p is NonNullable<typeof p> => !!p?.account);

    // O valor apresentado é o da linha de categoria quando existe; numa
    // transferência é o enviado, e nos restantes casos a linha de saída.
    const shown = categoryPosting ?? legs?.sent ?? accountPostings.find((p) => p.amount.isNegative());
    const signedAmount = shown?.amount ?? new Prisma.Decimal(0);

    return {
      id: t.id,
      kind: t.kind,
      status: t.status,
      description: t.description,
      date: formatIso(t.date),
      /** The result of an active pairing: undone by unpairing, never by cancelling. */
      paired: (t.pairsAsTransfer?.length ?? 0) > 0,
      merchant: t.merchant?.name ?? null,
      category: categoryPosting?.category
        ? { id: categoryPosting.category.id, name: categoryPosting.category.name, type: categoryPosting.category.type }
        : null,
      // A cross-currency transfer has two postings per account (own currency
      // first, then the counterpart leg): list each account once.
      accounts: accountPostings
        .filter((p, i, all) => all.findIndex((q) => q.account!.id === p.account!.id) === i)
        .map((p) => ({
          id: p.account!.id,
          name: p.account!.name,
          kind: p.account!.kind,
          amount: toMoneyString(p.amount.toString()),
        })),
      amount: toMoneyString(signedAmount.abs().toString()),
      currency: shown?.currency ?? accountPostings[0]?.currency ?? 'EUR',
      /** A cross-currency transfer: what the destination account received, in its own currency. */
      received:
        legs?.received && legs.received.currency !== (shown?.currency ?? legs.sent?.currency)
          ? {
              amount: toMoneyString(new Prisma.Decimal(legs.received.amount.toString()).abs().toString()),
              currency: legs.received.currency,
            }
          : null,
      /** Active refund links: money received for this expense, or the part of this credit already identified. */
      refundLinked: toMoneyString(add(...[...t.refundsReceived, ...t.refundsGiven].map((l) => l.amount.toString()))),
      /** True when there are links to look at, including undone ones. */
      refundHistory: t._count.refundsReceived + t._count.refundsGiven > 0,
      /** Set when this movement reverses a previous purchase. */
      reversalOfId: t.reversalOfId ?? null,
      responsiblePersonId: t.responsiblePersonId ?? null,
      installment: t.installment
        ? {
            planId: t.installment.plan.id,
            sequence: t.installment.sequence,
            total: t.installment.plan.installmentCount,
            planDescription: t.installment.plan.description,
            purchaseDate: formatIso(t.installment.plan.purchaseDate),
          }
        : null,
    };
  }
}
