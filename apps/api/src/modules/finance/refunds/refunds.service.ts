import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { revokeStaleAdjustments } from '../contracts/bill-settlement';
import { newId } from '../../../shared/id';
import { add, moneyDigits, toDecimal, toMoneyString, moneyText } from '../../../shared/money';
import { assertTransactionsVisible, hiddenAccountIds, noHiddenPostings, type Viewer } from '../../../platform/visibility/holder-visibility';
import { formatIso } from '../../../shared/dates';
import { textOrCode } from '../../../shared/error-catalog';
import {
  AMOUNTS_SELECT,
  assertValid,
  creditAmounts,
  creditProblem,
  expenseAmounts,
  expenseProblem,
  chronologyProblem,
  purchaseDateOf,
  type AmountsRow,
} from './refund-amounts';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

export interface Allocation {
  expenseTransactionId: string;
  amount: string;
}

export interface LinkInput {
  creditTransactionId: string;
  allocations: Allocation[];
  note?: string;
}

const MAX_CANDIDATES = 50;
/** Expenses read per candidate search. Beyond this the list is partial and says so. */
const CANDIDATE_SCAN_LIMIT = 500;
/** Older expenses are only offered when searched for by description. */
const CANDIDATE_DAYS = 400;
const DAY_MS = 86_400_000;

/**
 * Refund links (ADR-0019). A person says that part of a credit refunds an
 * expense. Nothing in the ledger changes: no posting, balance, category or card
 * statement. Nothing is ever linked automatically.
 */
@Injectable()
export class RefundsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Distributes (part of) a credit over one or more expenses. All or nothing.
   * The credit and the expenses are locked in id order — the same row lock that
   * cancelling, reversing and pairing take — and only then are the limits read.
   */
  async link(householdId: string, input: LinkInput, actorId?: string) {
    return this.prisma.$transaction((tx) => this.linkInTx(tx, householdId, input, actorId, true));
  }

  /** The same, inside a transaction the caller owns (a refund recorded together with its link). */
  async linkInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    input: LinkInput,
    actorId?: string,
    /** The amounts were entered by a person (D8 applies), not derived by the system. */
    typed = false,
  ) {
    const ids = input.allocations.map((a) => a.expenseTransactionId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException({ messageCode: 'REFUND_DUPLICATE_EXPENSE' });
    }
    if (ids.includes(input.creditTransactionId)) {
      throw new BadRequestException({ messageCode: 'REFUND_SELF_REFERENCE' });
    }
    for (const a of input.allocations) {
      if (!toDecimal(a.amount).greaterThan(0)) {
        throw new BadRequestException({ messageCode: 'REFUND_AMOUNT_NOT_POSITIVE' });
      }
    }

    const rows = await this.lock(tx, householdId, [input.creditTransactionId, ...ids]);
    const credit = rows.get(input.creditTransactionId)!;
    assertValid(creditProblem(credit));
    const money = creditAmounts(credit);

    const total = add(...input.allocations.map((a) => a.amount));
    if (total.greaterThan(money.remaining)) {
      throw new BadRequestException({
        messageCode: 'REFUND_TOTAL_EXCEEDS_CREDIT_REMAINING',
        messageParams: { total: moneyText(total, money.currency), remaining: moneyText(money.remaining, money.currency) },
      });
    }

    const created: string[] = [];
    for (const allocation of input.allocations) {
      const expense = rows.get(allocation.expenseTransactionId)!;
      assertValid(expenseProblem(expense));
      assertValid(chronologyProblem(credit, expense));
      const amounts = expenseAmounts(expense);
      if (amounts.currency !== money.currency) {
        throw new BadRequestException({
          messageCode: 'REFUND_CURRENCY_MISMATCH',
          messageParams: { creditCurrency: money.currency, expenseCurrency: amounts.currency },
        });
      }
      const already = await tx.refundLink.count({
        where: { householdId, creditTransactionId: credit.id, expenseTransactionId: expense.id, unlinkedAt: null },
      });
      if (already > 0) {
        throw new ConflictException({ messageCode: 'REFUND_CREDIT_ALREADY_LINKED', messageParams: { description: expense.description } });
      }
      if (typed) {
        assertCurrencyPrecision(
          allocation.amount,
          amounts.currency,
          'allocations.amount',
          amounts.eligible.toString(),
          money.remaining.toString(),
        );
      }
      if (toDecimal(allocation.amount).greaterThan(amounts.eligible)) {
        throw new BadRequestException({
          messageCode: 'REFUND_AMOUNT_EXCEEDS_ELIGIBLE',
          messageParams: { description: expense.description, eligible: moneyText(amounts.eligible, amounts.currency) },
        });
      }
      const id = newId();
      await tx.refundLink.create({
        data: {
          id,
          householdId,
          creditTransactionId: credit.id,
          expenseTransactionId: expense.id,
          amount: new Prisma.Decimal(toDecimal(allocation.amount).toString()),
          currency: amounts.currency,
          note: input.note?.trim() || null,
          createdByUserId: actorId,
        },
      });
      await this.audit(
        tx,
        householdId,
        'refund.linked',
        id,
        actorId,
        textOrCode('REFUND_AUDIT_LINKED', {
          creditId: credit.id,
          expenseId: expense.id,
          amount: moneyDigits(allocation.amount, amounts.currency),
          currency: amounts.currency,
        }),
        ['amount'],
      );
      created.push(id);
    }
    return {
      linkIds: created,
      credit: {
        received: toMoneyString(money.received),
        linked: toMoneyString(money.linked.plus(total)),
        unidentified: toMoneyString(money.remaining.minus(total)),
        currency: money.currency,
      },
    };
  }

  /** Movimentos de uma ligação de reembolso têm de ser visíveis (ADR-0050). */
  assertVisibleIn(householdId: string, ids: string[], viewer: Viewer): Promise<void> {
    return assertTransactionsVisible(this.prisma, householdId, ids, viewer);
  }

  async assertLinkVisible(householdId: string, linkId: string, viewer: Viewer): Promise<void> {
    const link = await this.prisma.refundLink.findFirst({
      where: { id: linkId, householdId },
      select: { creditTransactionId: true, expenseTransactionId: true },
    });
    if (!link) return;
    await assertTransactionsVisible(this.prisma, householdId, [link.creditTransactionId, link.expenseTransactionId], viewer);
  }

  /** Undoes one link. The row stays, with who, when and why. */
  async unlink(householdId: string, linkId: string, reason: string, actorId?: string) {
    const why = reason.trim();
    if (!why) throw new BadRequestException({ messageCode: 'REFUND_REASON_REQUIRED' });
    return this.prisma.$transaction(async (tx) => {
      const link = await tx.refundLink.findFirst({ where: { id: linkId, householdId } });
      if (!link) throw new NotFoundException({ messageCode: 'REFUND_LINK_NOT_FOUND' });
      await this.lock(tx, householdId, [link.creditTransactionId, link.expenseTransactionId]);
      const updated = await tx.refundLink.updateMany({
        where: { id: linkId, householdId, unlinkedAt: null },
        data: { unlinkedAt: new Date(), unlinkedByUserId: actorId, unlinkReason: why },
      });
      if (updated.count !== 1) throw new BadRequestException({ messageCode: 'REFUND_LINK_ALREADY_UNDONE' });
      await revokeStaleAdjustments(tx, householdId, { transactionIds: [link.expenseTransactionId] }, actorId);
      await this.audit(
        tx,
        householdId,
        'refund.unlinked',
        linkId,
        actorId,
        textOrCode('REFUND_AUDIT_UNLINKED', {
          reason: why,
          creditId: link.creditTransactionId,
          expenseId: link.expenseTransactionId,
          amount: moneyDigits(link.amount.toString(), link.currency),
          currency: link.currency,
        }),
        ['unlinkedAt'],
      );
      return { id: linkId, unlinked: true, creditTransactionId: link.creditTransactionId };
    });
  }

  /** Gross, refunded and net of an expense (or the split of a credit), with history. */
  async detail(householdId: string, transactionId: string, viewer: Viewer) {
    await assertTransactionsVisible(this.prisma, householdId, [transactionId], viewer);
    const row = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      select: AMOUNTS_SELECT,
    });
    if (!row) throw new NotFoundException({ messageCode: 'REFUND_TRANSACTION_NOT_FOUND' });
    if (row.kind !== 'EXPENSE' && row.kind !== 'INCOME') {
      throw new BadRequestException({ messageCode: 'REFUND_ONLY_EXPENSE_INCOME' });
    }
    const isCredit = row.kind === 'INCOME';
    const side = {
      select: { id: true, date: true, description: true, installment: { select: { plan: { select: { purchaseDate: true } } } } },
    };
    const links = await this.prisma.refundLink.findMany({
      where: { householdId, ...(isCredit ? { creditTransactionId: row.id } : { expenseTransactionId: row.id }) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { credit: side, expense: side },
    });
    const history = links.map((l) => {
      const other = isCredit ? l.expense : l.credit;
      return {
        id: l.id,
        amount: toMoneyString(l.amount.toString()),
        currency: l.currency,
        active: l.unlinkedAt === null,
        note: l.note,
        createdAt: l.createdAt.toISOString(),
        unlinkedAt: l.unlinkedAt?.toISOString() ?? null,
        unlinkReason: l.unlinkReason,
        other: { id: other.id, date: formatIso(other.date), description: other.description },
        /** Links made before C10 can have money older than the purchase: shown, never undone alone. */
        beforePurchase: l.credit.date < purchaseDateOf(l.expense),
      };
    });
    const head = { transactionId: row.id, date: formatIso(row.date), description: row.description, links: history };
    const cancelled = row.status === 'CANCELLED';

    if (isCredit) {
      const problem = creditProblem(row);
      const a = row.postings.some((p) => p.accountId !== null) ? creditAmounts(row) : null;
      return {
        ...head,
        role: 'CREDIT' as const,
        currency: a?.currency ?? '',
        linkable: problem === null && a !== null && a.remaining.greaterThan(0),
        received: toMoneyString(a?.received ?? '0'),
        linked: toMoneyString(a?.linked ?? '0'),
        unidentified: toMoneyString(cancelled ? '0' : (a?.remaining ?? '0')),
      };
    }
    const a = expenseAmounts(row);
    return {
      ...head,
      role: 'EXPENSE' as const,
      currency: a.currency,
      gross: toMoneyString(a.gross),
      reversed: toMoneyString(a.reversed),
      refunded: toMoneyString(a.linked),
      net: toMoneyString(a.eligible),
    };
  }

  /**
   * Expenses a credit might refund, best guesses first. Read only: it is asked
   * for by a button and links nothing.
   */
  async candidates(householdId: string, creditId: string, viewer: Viewer, search?: string) {
    await assertTransactionsVisible(this.prisma, householdId, [creditId], viewer);
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const credit = await this.prisma.transaction.findFirst({
      where: { id: creditId, householdId },
      select: { ...AMOUNTS_SELECT, merchantId: true },
    });
    if (!credit) throw new NotFoundException({ messageCode: 'REFUND_TRANSACTION_NOT_FOUND' });
    assertValid(creditProblem(credit));
    const money = creditAmounts(credit);
    const term = search?.trim();

    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId,
        kind: 'EXPENSE',
        AND: [noHiddenPostings(hidden)],
        status: COUNTED_STATUS,
        reversalOfId: null,
        postings: { some: { categoryId: { not: null }, currency: money.currency } },
        // The refund cannot be older than the purchase. Installments are dated on
        // their due dates, so what counts for them is the purchase date.
        OR: [{ installmentId: null, date: { lte: credit.date } }, { installment: { plan: { purchaseDate: { lte: credit.date } } } }],
        ...(term
          ? { description: { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } }
          : { date: { gte: new Date(credit.date.getTime() - CANDIDATE_DAYS * DAY_MS) } }),
        refundsReceived: { none: { creditTransactionId: creditId, unlinkedAt: null } },
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: CANDIDATE_SCAN_LIMIT,
      select: { ...AMOUNTS_SELECT, merchantId: true, merchant: { select: { name: true } } },
    });

    const scored = rows
      .filter((r) => expenseProblem(r) === null)
      .map((r) => ({ row: r, amounts: expenseAmounts(r) }))
      .filter((r) => r.amounts.eligible.greaterThan(0))
      .map(({ row, amounts }) => {
        const reasons: string[] = [];
        let score = 0;
        if (amounts.eligible.equals(money.remaining)) {
          score += 4;
          reasons.push(textOrCode('REFUND_REASON_SAME_AMOUNT'));
        }
        if (credit.merchantId && row.merchantId === credit.merchantId) {
          score += 2;
          reasons.push(textOrCode('REFUND_REASON_SAME_MERCHANT'));
        }
        const days = Math.abs(credit.date.getTime() - row.date.getTime()) / DAY_MS;
        if (days <= 45) {
          score += 1;
          reasons.push(textOrCode('REFUND_REASON_CLOSE_DATE'));
        }
        return {
          score,
          days,
          item: {
            transactionId: row.id,
            date: formatIso(row.date),
            description: row.description,
            merchant: row.merchant?.name ?? null,
            currency: amounts.currency,
            gross: toMoneyString(amounts.gross),
            eligible: toMoneyString(amounts.eligible),
            reasons,
            installment: row.installment
              ? { planId: row.installment.plan.id, sequence: row.installment.sequence, total: row.installment.plan.installmentCount }
              : null,
          },
        };
      })
      .sort((a, b) => b.score - a.score || a.days - b.days);

    // The installments of one purchase stay together, in order, where the best one landed.
    const ordered: (typeof scored)[number]['item'][] = [];
    const placed = new Set<string>();
    for (const { item } of scored) {
      if (placed.has(item.transactionId)) continue;
      const group = item.installment
        ? scored
            .filter((s) => s.item.installment?.planId === item.installment!.planId)
            .map((s) => s.item)
            .sort((a, b) => a.installment!.sequence - b.installment!.sequence)
        : [item];
      for (const g of group) {
        placed.add(g.transactionId);
        ordered.push(g);
      }
    }

    return {
      credit: {
        transactionId: credit.id,
        currency: money.currency,
        received: toMoneyString(money.received),
        unidentified: toMoneyString(money.remaining),
      },
      items: ordered.slice(0, MAX_CANDIDATES),
      // Partial when the scan hit its cap (older expenses were never read) or when
      // more than MAX_CANDIDATES qualified: both mean the list is not the full set.
      truncated: rows.length === CANDIDATE_SCAN_LIMIT || ordered.length > MAX_CANDIDATES,
    };
  }

  /** Locks the rows in id order, then reads them. Anything foreign is "not found". */
  private async lock(tx: Prisma.TransactionClient, householdId: string, ids: string[]): Promise<Map<string, AmountsRow>> {
    const ordered = [...new Set(ids)].sort();
    for (const id of ordered) {
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
    }
    const rows = await tx.transaction.findMany({ where: { id: { in: ordered }, householdId }, select: AMOUNTS_SELECT });
    if (rows.length !== ordered.length) throw new NotFoundException({ messageCode: 'REFUND_TRANSACTION_NOT_FOUND' });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async audit(
    tx: Prisma.TransactionClient,
    householdId: string,
    action: string,
    entityId: string,
    actorId: string | undefined,
    reason: string,
    changedFields: string[],
  ) {
    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action,
        entityType: 'RefundLink',
        entityId,
        reason,
        changedFields,
      },
    });
  }
}
