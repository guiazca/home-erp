import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { formatIso } from '../../../shared/dates';
import { textOrCode } from '../../../shared/error-catalog';
import { add, moneyDigits, toDecimal, toMoneyString, moneyText } from '../../../shared/money';
import {
  ACTIVE_ADJUSTMENTS,
  DEBIT_INCLUDE,
  activePayments,
  billStanding,
  grossAmount,
  returnedAmount,
  revokeStaleAdjustments,
  settlementOf,
  type DebitRow,
} from './bill-settlement';
import { PRICE_VERSIONS, toTerms } from './contract-terms';
import { todayIn } from '../../../shared/today';
import { AUTO_RESOLUTION, closeDebitAlerts, isAutoResolution } from './debit-alerts';
import { AUDIT_RULE, AUDIT_RULE_VERSION, auditThreeLevels, type AuditResult, type Finding } from './three-level-audit';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';

export { AUTO_RESOLUTION };

/**
 * Bills read per query by the sweep. A processing batch, not a listing limit: the
 * sweep goes on until no bill is left, so the number of bills is not capped.
 */
export const SWEEP_BATCH_SIZE = 100;

interface Subject {
  /** What the alert is about. A debit is judged against one contract, so both are in the key. */
  key: string;
  type: 'Bill' | 'Transaction';
  id: string;
  billId: string | null;
  label: string;
  evidence: Record<string, unknown>;
}

/** What a debit charged in `currency`, net of its own reversals. */
function debitAmount(t: DebitRow, currency: string): string | null {
  const gross = grossAmount(t, currency);
  if (gross === null) return null;
  const linked = add(...t.refundsReceived.filter((r) => r.currency === currency).map((r) => r.amount.toString()));
  return toMoneyString(toDecimal(gross).minus(returnedAmount(t, currency)).plus(linked));
}

/** What the debit cost in the end: reversals and linked refunds taken off. */
function netCost(t: DebitRow, currency: string): string | null {
  const gross = grossAmount(t, currency);
  return gross === null ? null : toMoneyString(toDecimal(gross).minus(returnedAmount(t, currency)));
}

/**
 * What is left of a debit to allocate to bills. Counted on the debit as it left
 * the account, so the order of allocating and returning money does not matter.
 */
function unallocated(t: DebitRow, currency: string): string {
  const left = toDecimal(grossAmount(t, currency) ?? '0').minus(add(...t.billPayments.map((a) => a.amount.toString())));
  return toMoneyString(left.isNegative() ? toDecimal('0') : left);
}

const presentDebit = (t: DebitRow, currency: string) => ({
  transactionId: t.id,
  date: formatIso(t.date),
  description: t.description,
  amount: netCost(t, currency),
  accounts: t.postings.filter((p) => p.account).map((p) => p.account!.name),
});

/**
 * Money came back on a paid bill and nobody said why. The bill stays paid and a
 * warning asks: lowered by the provider, or owed again (C7-C).
 */
function addPendingSettlement(result: AuditResult, pending: string, billed: string, currency: string): void {
  result.findings.push({
    type: 'SETTLEMENT_PENDING',
    severity: 'LOW',
    expected: billed,
    actual: toMoneyString(toDecimal(billed).minus(pending)),
    delta: toMoneyString(toDecimal(pending).negated()),
    title: textOrCode('CONTRACT_AUDIT_TITLE_SETTLEMENT_PENDING'),
    explanation: textOrCode('CONTRACT_AUDIT_SETTLEMENT_PENDING', { amount: moneyDigits(pending, currency), currency }),
  });
  if (result.status !== 'DIVERGENT') result.status = 'SETTLEMENT_PENDING';
}

/**
 * Reads the three levels and, when asked, records alerts. It never edits a bill,
 * a contract or an amount. Linking a debit to a bill only sets that link, audited.
 */
@Injectable()
export class ContractAuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Bills of a contract, newest period first, one page at a time (DE-12). */
  async billsOfContract(householdId: string, contractId: string, filters: { limit?: number; cursor?: string } = {}) {
    await this.contract(householdId, contractId);
    const limit = pageSize(filters.limit);
    const where = { householdId, contractId, voidedAt: null };
    // The cursor only marks a position: it must be a bill of this contract and household.
    if (filters.cursor) {
      const owned = await this.prisma.bill.findFirst({ where: { ...where, id: filters.cursor }, select: { id: true } });
      if (!owned) return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.bill.findMany({
      where,
      orderBy: [{ periodEnd: 'desc' }, { id: 'desc' }],
      ...cursorTake(limit, filters.cursor),
    });
    const page = toCursorPage(rows, limit);
    return {
      items: page.items.map((b) => ({
        id: b.id,
        billNumber: b.billNumber,
        periodStart: formatIso(b.periodStart),
        periodEnd: formatIso(b.periodEnd),
        dueDate: formatIso(b.dueDate),
        totalAmount: toMoneyString(b.totalAmount.toString()),
        currency: b.currency,
      })),
      nextCursor: page.nextCursor,
    };
  }

  /**
   * Allocates (part of) a debit to a bill. Without an amount the whole remainder
   * of the debit is allocated, so an overpayment stays visible to the audit; give
   * an amount when one debit pays several bills.
   */
  async linkPayment(householdId: string, billId: string, transactionId: string, actorId?: string, amount?: string) {
    return this.prisma.$transaction(async (tx) => {
      // The row lock makes concurrent allocations of one debit queue up.
      await this.lockTransaction(tx, householdId, transactionId);
      // And the bill row makes a voiding of the same bill queue too.
      await tx.$queryRaw`SELECT id FROM finance.bills WHERE id = ${billId}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
      const bill = await tx.bill.findFirst({
        where: { id: billId, householdId },
        select: { currency: true, totalAmount: true, voidedAt: true },
      });
      if (!bill) throw new NotFoundException({ messageCode: 'CONTRACT_BILL_NOT_FOUND' });
      // A voided bill is owed nothing: no money can pay it.
      if (bill.voidedAt) throw new BadRequestException({ messageCode: 'BILL_VOIDED' });
      if (bill.totalAmount.isNegative()) {
        throw new BadRequestException({ messageCode: 'CONTRACT_BILL_IS_CREDIT' });
      }
      const debit = await this.debit(tx, householdId, transactionId, bill.currency);
      const existing = debit.billPayments.find((p) => p.billId === billId);
      if (existing) {
        if (amount === undefined || existing.amount.equals(amount)) return { linked: true, changed: false };
        throw new BadRequestException({ messageCode: 'CONTRACT_DEBIT_ALREADY_LINKED' });
      }
      const left = unallocated(debit, bill.currency);
      if (amount !== undefined) {
        assertCurrencyPrecision(amount, bill.currency, 'amount', left, bill.totalAmount.toString());
      }
      const value = amount ?? left;
      if (!toDecimal(left).greaterThan(0)) {
        throw new BadRequestException({ messageCode: 'CONTRACT_DEBIT_FULLY_ASSIGNED' });
      }
      if (!toDecimal(value).greaterThan(0) || toDecimal(value).greaterThan(left)) {
        throw new BadRequestException({
          messageCode: 'CONTRACT_AUDIT_AMOUNT_ABOVE_REMAINING',
          messageParams: { remaining: moneyText(toDecimal(left), bill.currency) },
        });
      }
      await tx.billPayment.create({
        data: { id: newId(), householdId, billId, transactionId, amount: value, createdById: actorId },
      });
      // Allocating more can move which bill holds returned money.
      await revokeStaleAdjustments(tx, householdId, { transactionIds: [transactionId] }, actorId);
      await closeDebitAlerts(tx, householdId, transactionId);
      await this.auditLink(tx, householdId, billId, transactionId, toMoneyString(value), 'bill.payment_linked', actorId);
      return { linked: true, changed: true };
    });
  }

  async unlinkPayment(householdId: string, billId: string, transactionId: string, reason: string, actorId?: string) {
    const why = reason.trim();
    return this.prisma.$transaction(async (tx) => {
      await this.lockTransaction(tx, householdId, transactionId);
      const link = await tx.billPayment.findFirst({ where: { householdId, billId, transactionId } });
      if (!link) throw new NotFoundException({ messageCode: 'CONTRACT_DEBIT_NOT_LINKED' });
      await tx.billPayment.delete({ where: { id: link.id } });
      await revokeStaleAdjustments(tx, householdId, { transactionIds: [transactionId], billIds: [billId] }, actorId);
      // The audit event keeps what was removed, and why.
      await this.auditLink(
        tx,
        householdId,
        billId,
        transactionId,
        toMoneyString(link.amount.toString()),
        'bill.payment_unlinked',
        actorId,
        why,
      );
      return { linked: false, changed: true };
    });
  }

  /**
   * Looks for divergences in every bill with a contract from the last year. It
   * only raises or closes alerts: linking and paying stay human decisions.
   * Signatures make repeated sweeps add nothing without new facts.
   *
   * Reads the bills in batches of `batchSize` (keyset on periodEnd desc, id desc),
   * so every bill is reached however many there are. `batchSize` limits how many
   * rows one query loads, not how many bills are audited.
   */
  async sweep(
    householdId: string,
    today: Date = new Date(),
    batchSize: number = SWEEP_BATCH_SIZE,
  ): Promise<{ audited: number; created: number }> {
    const window = { householdId, contractId: { not: null }, periodEnd: { gte: new Date(today.getTime() - 366 * 86_400_000) } };
    // Zero or fractional would end the loop at once and report nothing audited: refuse it.
    if (!Number.isInteger(batchSize) || batchSize < 1) throw new RangeError('batchSize tem de ser um inteiro positivo.');
    let audited = 0;
    let created = 0;
    let after: { periodEnd: Date; id: string } | null = null;
    for (;;) {
      // Strictly after the last bill read: the id breaks ties on periodEnd, so no bill repeats or is skipped.
      const page: Prisma.BillWhereInput | undefined = after
        ? { OR: [{ periodEnd: { lt: after.periodEnd } }, { periodEnd: after.periodEnd, id: { lt: after.id } }] }
        : undefined;
      const bills: { id: string; periodEnd: Date }[] = await this.prisma.bill.findMany({
        where: page ? { AND: [window, page] } : window,
        select: { id: true, periodEnd: true },
        orderBy: [{ periodEnd: 'desc' }, { id: 'desc' }],
        take: batchSize,
      });
      if (bills.length === 0) break;
      for (const bill of bills) {
        const result = await this.auditBill(householdId, bill.id, true, today);
        created += (result.alerts?.created ?? 0) + (result.alerts?.reopened ?? 0);
      }
      audited += bills.length;
      after = bills[bills.length - 1]!;
    }
    return { audited, created };
  }

  async auditBill(householdId: string, billId: string, record: boolean, now: Date = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      // Serialises concurrent recordings of the same bill.
      if (record)
        await tx.$queryRaw`SELECT id FROM finance.bills WHERE id = ${billId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const bill = await tx.bill.findFirst({
        where: { id: billId, householdId },
        include: {
          contract: { include: { priceVersions: PRICE_VERSIONS } },
          provider: { select: { name: true } },
          payments: activePayments(householdId),
          adjustments: ACTIVE_ADJUSTMENTS,
        },
      });
      if (!bill) throw new NotFoundException({ messageCode: 'CONTRACT_BILL_NOT_FOUND' });
      const debits = bill.payments
        .map(({ transaction: t }) => {
          const settlement = settlementOf(t, bill.currency);
          return {
            ...presentDebit(t, bill.currency),
            /** What of this debit pays THIS bill. */
            amount: settlement.paid.get(billId)!,
            debitTotal: netCost(t, bill.currency) ?? '0',
            unallocated: settlement.unallocated,
            refundsBeyondBills: settlement.refundsBeyondBills,
          };
        })
        .sort((x, y) => x.date.localeCompare(y.date) || x.transactionId.localeCompare(y.transactionId));
      // A credit, like a voided bill, asks for no payment.
      if (bill.totalAmount.isNegative() || bill.voidedAt) {
        // Nothing to compare: it asks for no payment. Earlier alerts no longer apply.
        const credit: AuditResult = {
          currency: bill.currency,
          contracted: null,
          billed: toMoneyString(bill.totalAmount.toString()),
          debited: null,
          toleranceAmount: '0.000000',
          status: 'NOT_COMPARABLE',
          findings: [],
          notes: bill.voidedAt ? [] : [textOrCode('CONTRACT_AUDIT_CREDIT_NOTE')],
        };
        const closed = record
          ? await this.record(tx, householdId, credit, {
              key: `Bill:${billId}`,
              type: 'Bill',
              id: billId,
              billId,
              label: bill.provider.name,
              evidence: { billId },
            })
          : null;
        return { ...credit, billId, contractId: bill.contractId, payments: [], settlement: billStanding(bill, [], []), alerts: closed };
      }
      const standing = billStanding(
        bill,
        bill.payments.map((p) => p.transaction),
        bill.adjustments,
      );
      const decided = toDecimal(standing.reduced).plus(standing.reopened).greaterThan(0);
      const result = auditThreeLevels({
        terms: bill.contract ? toTerms(bill.contract, formatIso(bill.periodEnd)) : null,
        referenceDate: formatIso(bill.periodEnd),
        // A reduction lowers what was billed; the bill itself is not rewritten.
        billTotal: standing.billed,
        debits: decided && debits.length ? [standing.paid] : debits.map((d) => d.amount),
        dueDate: formatIso(bill.dueDate),
        today: await this.householdToday(tx, householdId, now),
        currency: bill.currency,
      });
      if (toDecimal(standing.pending).greaterThan(0)) addPendingSettlement(result, standing.pending, standing.billed, bill.currency);
      if (toDecimal(standing.reduced).greaterThan(0)) {
        result.notes.push(
          textOrCode('CONTRACT_AUDIT_REDUCED', {
            amount: moneyDigits(standing.reduced, bill.currency),
            billed: moneyDigits(standing.billTotal, bill.currency),
          }),
        );
      }
      if (toDecimal(standing.reopened).greaterThan(0)) {
        result.notes.push(textOrCode('CONTRACT_AUDIT_REOPENED', { amount: moneyText(toDecimal(standing.reopened), bill.currency) }));
      }
      const alerts = record
        ? await this.record(tx, householdId, result, {
            key: `Bill:${billId}`,
            type: 'Bill',
            id: billId,
            billId,
            label: bill.provider.name,
            evidence: {
              billId,
              contractId: bill.contractId,
              periodEnd: formatIso(bill.periodEnd),
              debits: debits.map((d) => ({ transactionId: d.transactionId, amount: d.amount, date: d.date })),
            },
          })
        : null;
      for (const d of debits) {
        if (toDecimal(d.unallocated).greaterThan(0)) {
          result.notes.push(
            textOrCode('CONTRACT_AUDIT_UNALLOCATED', {
              date: d.date,
              amount: moneyText(toDecimal(d.unallocated), bill.currency),
            }),
          );
        }
      }
      return { ...result, billId, contractId: bill.contractId, payments: debits, settlement: standing, alerts };
    });
  }

  /**
   * Re-evaluates what money received back may have changed: the bills paid by the
   * refunded expenses and the alerts raised on those debits. `ids` may be
   * expenses or credits (including a credit that was just cancelled). Like the
   * sweep, it only raises or closes alerts.
   */
  async reauditAfterRefundChange(householdId: string, ids: string[]): Promise<{ bills: number; debits: number }> {
    const links = await this.prisma.refundLink.findMany({
      where: { householdId, creditTransactionId: { in: ids } },
      select: { expenseTransactionId: true },
    });
    // A reversal (benefit card) changes the debit it reverses.
    const reversals = await this.prisma.transaction.findMany({
      where: { householdId, id: { in: ids }, reversalOfId: { not: null } },
      select: { reversalOfId: true },
    });
    const expenses = [...new Set([...ids, ...links.map((l) => l.expenseTransactionId), ...reversals.map((t) => t.reversalOfId!)])];

    const payments = await this.prisma.billPayment.findMany({
      where: { householdId, transactionId: { in: expenses } },
      select: { billId: true },
      distinct: ['billId'],
    });
    for (const { billId } of payments) await this.auditBill(householdId, billId, true);

    let debits = 0;
    for (const expense of expenses) {
      // Alerts about a debit without a bill: only the ones already raised.
      const raised = await this.prisma.discrepancy.findMany({
        where: { householdId, detectedByRule: AUDIT_RULE, billId: null, evidence: { path: ['transactionId'], equals: expense } },
        select: { evidence: true },
      });
      for (const contractId of new Set(raised.map((d) => (d.evidence as { contractId: string }).contractId))) {
        try {
          await this.auditDebit(householdId, contractId, expense, true);
          debits += 1;
        } catch (error) {
          // Cancelled or since linked to a bill: that path closes its own alerts.
          if (!(error instanceof BadRequestException || error instanceof NotFoundException)) throw error;
        }
      }
    }
    return { bills: payments.length, debits };
  }

  /** Contract × one bank debit for which there is no bill. */
  async auditDebit(householdId: string, contractId: string, transactionId: string, record: boolean) {
    return this.prisma.$transaction(async (tx) => {
      if (record) await this.lockTransaction(tx, householdId, transactionId);
      const contract = await this.contract(householdId, contractId, tx);
      const debit = await this.debit(tx, householdId, transactionId, contract.currency);
      if (debit.billPayments.length > 0) {
        throw new BadRequestException({ messageCode: 'CONTRACT_DEBIT_LINKED_AUDIT_BILL' });
      }
      const view = presentDebit(debit, contract.currency);
      const result = auditThreeLevels({
        terms: toTerms(contract, view.date),
        referenceDate: view.date,
        billTotal: null,
        debits: [view.amount!],
        dueDate: null,
        today: await this.householdToday(tx, householdId, new Date()),
        currency: contract.currency,
      });
      const alerts = record
        ? await this.record(tx, householdId, result, {
            key: `Transaction:${transactionId}:Contract:${contractId}`,
            type: 'Transaction',
            id: transactionId,
            billId: null,
            label: contract.name,
            evidence: { contractId, transactionId, debitDate: view.date },
          })
        : null;
      return { ...result, contractId, payments: [view], alerts };
    });
  }

  /**
   * One alert per distinct fact. The signature holds the compared figures, so
   * repeating the audit adds nothing, and an alert the user resolved or dismissed
   * stays closed. Alerts whose figures no longer diverge are closed by the system
   * (and reopened if the same figures come back).
   */
  private async record(
    tx: Prisma.TransactionClient,
    householdId: string,
    result: AuditResult,
    subject: Subject,
  ): Promise<{ created: number; reopened: number; closed: number }> {
    const signatureOf = (f: Finding) => `${subject.key}:${f.type}:${f.expected}:${f.actual}`;
    const current = new Set(result.findings.map(signatureOf));
    const existing = await tx.discrepancy.findMany({
      where: {
        householdId,
        detectedByRule: AUDIT_RULE,
        evidence: { path: ['subject'], equals: subject.key },
      },
      include: { reviewItem: true },
    });
    const bySignature = new Map(existing.map((d) => [(d.evidence as { signature: string }).signature, d]));
    const alerts = { created: 0, reopened: 0, closed: 0 };

    for (const finding of result.findings) {
      const signature = signatureOf(finding);
      const known = bySignature.get(signature);
      if (known) {
        if (known.reviewItem?.status === 'RESOLVED' && isAutoResolution(known.reviewItem.resolution)) {
          await tx.reviewItem.update({
            where: { id: known.reviewItem.id },
            data: { status: 'OPEN', resolvedAt: null, resolution: null },
          });
          alerts.reopened += 1;
        }
        continue;
      }
      const discrepancyId = newId();
      await tx.discrepancy.create({
        data: {
          id: discrepancyId,
          householdId,
          billId: subject.billId,
          type: finding.type,
          severity: finding.severity,
          title: `${subject.label} — ${finding.title}`,
          explanation: finding.explanation,
          evidence: {
            ...subject.evidence,
            subject: subject.key,
            signature,
            contracted: result.contracted,
            billed: result.billed,
            debited: result.debited,
            toleranceAmount: result.toleranceAmount,
          },
          expectedAmount: finding.expected,
          actualAmount: finding.actual,
          deltaAmount: finding.delta,
          currency: result.currency,
          detectedByRule: AUDIT_RULE,
          ruleVersion: AUDIT_RULE_VERSION,
        },
      });
      await tx.reviewItem.create({
        data: {
          id: newId(),
          householdId,
          kind: 'DISCREPANCY',
          severity: finding.severity,
          title: `${subject.label} — ${finding.title}`,
          description: finding.explanation,
          financialImpact: new Prisma.Decimal(finding.delta).abs(),
          currency: result.currency,
          subjectType: subject.type,
          subjectId: subject.id,
          discrepancyId,
        },
      });
      alerts.created += 1;
    }

    const stale = existing.filter(
      (d) =>
        !current.has((d.evidence as { signature: string }).signature) &&
        d.reviewItem &&
        d.reviewItem.status !== 'RESOLVED' &&
        d.reviewItem.status !== 'DISMISSED',
    );
    for (const d of stale) {
      // Conditional: never overwrites a decision the user takes at the same moment.
      const { count } = await tx.reviewItem.updateMany({
        where: { id: d.reviewItem!.id, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
        data: { status: 'RESOLVED', resolvedAt: new Date(), resolution: AUTO_RESOLUTION },
      });
      alerts.closed += count;
    }
    return alerts;
  }

  /** "Overdue" is judged by the household's civil date, not the server's UTC date. */
  private async householdToday(tx: Prisma.TransactionClient, householdId: string, now: Date): Promise<string> {
    const { timezone } = await tx.household.findUniqueOrThrow({ where: { id: householdId }, select: { timezone: true } });
    return formatIso(todayIn(timezone, now));
  }

  private async contract(householdId: string, id: string, client: Prisma.TransactionClient = this.prisma) {
    const contract = await client.contract.findFirst({ where: { id, householdId }, include: { priceVersions: PRICE_VERSIONS } });
    if (!contract) throw new NotFoundException({ messageCode: 'CONTRACT_NOT_FOUND' });
    return contract;
  }

  /** An active expense of this household, charged in `currency`. */
  private async debit(tx: Prisma.TransactionClient, householdId: string, id: string, currency: string) {
    const found = await tx.transaction.findFirst({ where: { id, householdId }, include: DEBIT_INCLUDE });
    if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_TRANSACTION_NOT_FOUND' });
    if (found.kind !== 'EXPENSE' || found.status === 'CANCELLED' || found.reversalOfId) {
      throw new BadRequestException({ messageCode: 'CONTRACT_DEBIT_ONLY_ACTIVE_EXPENSE' });
    }
    if (debitAmount(found, currency) === null) {
      throw new BadRequestException({ messageCode: 'CONTRACT_AUDIT_DEBIT_CURRENCY', messageParams: { currency } });
    }
    return found;
  }

  private async lockTransaction(tx: Prisma.TransactionClient, householdId: string, id: string) {
    await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
  }

  private async auditLink(
    tx: Prisma.TransactionClient,
    householdId: string,
    billId: string,
    transactionId: string,
    amount: string,
    action: string,
    actorId?: string,
    why?: string,
  ) {
    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action,
        entityType: 'Bill',
        entityId: billId,
        reason: `transaction=${transactionId} amount=${amount}${why ? ` reason=${why}` : ''}`,
      },
    });
  }
}
