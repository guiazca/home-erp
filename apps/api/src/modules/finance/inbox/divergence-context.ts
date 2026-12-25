import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { formatIso } from '../../../shared/dates';
import { toMoneyString } from '../../../shared/money';

/**
 * What a divergence alert is read from: the alert and the record it is about.
 * Everything here is already stored; nothing is recalculated and nothing is written.
 */
export interface DivergenceSource {
  id: string;
  currency: string | null;
  subjectType: string | null;
  subjectId: string | null;
  discrepancy: {
    type: string;
    expectedAmount: Prisma.Decimal | null;
    actualAmount: Prisma.Decimal | null;
    deltaAmount: Prisma.Decimal | null;
    currency: string | null;
    billId: string | null;
    evidence: Prisma.JsonValue;
  };
}

export interface DivergenceContext {
  provider: { id: string; name: string } | null;
  contract: { id: string; name: string } | null;
  /** Civil dates. Period of the bill, or the date of the charge or the debit when there is no bill. */
  period: { start: string; end: string } | null;
  /** Decimal strings in the alert's currency. `null` when the alert does not say it. */
  amounts: {
    currency: string | null;
    expected: string | null;
    billed: string | null;
    debited: string | null;
    difference: string | null;
  };
  /** Metadata of the attached files that back the alert. The file contents are never read here. */
  documents: Array<{ id: string; label: string; source: 'BILL' | 'TRANSACTION'; sourceId: string }>;
  bill: { id: string } | null;
  transaction: { id: string } | null;
}

export interface DivergenceReadModel {
  context: DivergenceContext;
  /**
   * Alerts with the same key are one question for the person: same contract (or provider,
   * when there is no contract) and same kind of divergence. Computed here, never in the UI.
   */
  groupKey: string;
}

function text(evidence: Prisma.JsonValue, key: string): string | null {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return null;
  const value = (evidence as Record<string, unknown>)[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function money(value: Prisma.Decimal | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toMoneyString(value.toString());
}

function unique(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((v): v is string => typeof v === 'string' && v.length > 0))];
}

/**
 * Reads the context of a set of alerts with a fixed number of queries, all scoped to the
 * household. Several alerts about the same bill or transaction share one lookup.
 */
export async function divergenceReadModels(
  prisma: PrismaService,
  householdId: string,
  sources: DivergenceSource[],
): Promise<Map<string, DivergenceReadModel>> {
  const txIds = unique(sources.filter((s) => s.subjectType === 'Transaction').map((s) => s.subjectId));
  const chargeIds = unique(sources.map((s) => text(s.discrepancy.evidence, 'expectedChargeId')));

  const [transactions, charges] = await Promise.all([
    txIds.length
      ? prisma.transaction.findMany({ where: { id: { in: txIds }, householdId }, select: { id: true, date: true, billId: true } })
      : [],
    chargeIds.length
      ? prisma.expectedCharge.findMany({
          where: { id: { in: chargeIds }, rule: { householdId } },
          select: { id: true, dueDate: true, rule: { select: { contractId: true } } },
        })
      : [],
  ]);
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const chargeById = new Map(charges.map((c) => [c.id, c]));

  const billIds = unique([
    ...sources.map((s) => (s.subjectType === 'Bill' ? s.subjectId : s.discrepancy.billId)),
    ...transactions.map((t) => t.billId),
  ]);
  const bills = billIds.length
    ? await prisma.bill.findMany({
        where: { id: { in: billIds }, householdId },
        select: {
          id: true,
          contractId: true,
          totalAmount: true,
          periodStart: true,
          periodEnd: true,
          provider: { select: { id: true, name: true } },
        },
      })
    : [];
  const billById = new Map(bills.map((b) => [b.id, b]));

  const contractIds = unique([
    ...bills.map((b) => b.contractId),
    ...sources.map((s) => text(s.discrepancy.evidence, 'contractId')),
    ...charges.map((c) => c.rule.contractId),
  ]);
  const contracts = contractIds.length
    ? await prisma.contract.findMany({
        where: { id: { in: contractIds }, householdId },
        select: { id: true, name: true, provider: { select: { id: true, name: true } } },
      })
    : [];
  const contractById = new Map(contracts.map((c) => [c.id, c]));

  // Only ids that the household-scoped lookups above returned: the alert's own ids are not trusted.
  const ownBillIds = bills.map((b) => b.id);
  const ownTxIds = transactions.map((t) => t.id);
  const attachments =
    ownBillIds.length || ownTxIds.length
      ? await prisma.attachment.findMany({
          // The file's own household too: the attachment has no household column, so this is the direct check (senior review 01b FIN-48).
          where: { OR: [{ billId: { in: ownBillIds } }, { transactionId: { in: ownTxIds } }], file: { householdId } },
          select: { id: true, billId: true, transactionId: true, label: true, file: { select: { originalName: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      : [];

  const out = new Map<string, DivergenceReadModel>();
  for (const s of sources) {
    const evidence = s.discrepancy.evidence;
    const transaction = s.subjectType === 'Transaction' ? (txById.get(s.subjectId ?? '') ?? null) : null;
    const billId = s.subjectType === 'Bill' ? s.subjectId : (s.discrepancy.billId ?? transaction?.billId ?? null);
    const bill = billId ? (billById.get(billId) ?? null) : null;
    const charge = chargeById.get(text(evidence, 'expectedChargeId') ?? '') ?? null;
    const contractId = bill?.contractId ?? text(evidence, 'contractId') ?? charge?.rule.contractId ?? null;
    const contract = contractId ? (contractById.get(contractId) ?? null) : null;
    const provider = contract?.provider ?? bill?.provider ?? null;

    const period = bill
      ? { start: formatIso(bill.periodStart), end: formatIso(bill.periodEnd) }
      : charge
        ? { start: formatIso(charge.dueDate), end: formatIso(charge.dueDate) }
        : transaction
          ? { start: formatIso(transaction.date), end: formatIso(transaction.date) }
          : null;

    const documents = attachments
      .filter((a) => (bill && a.billId === bill.id) || (transaction && a.transactionId === transaction.id))
      .map((a) => ({
        id: a.id,
        label: a.label ?? a.file.originalName,
        source: a.billId ? ('BILL' as const) : ('TRANSACTION' as const),
        sourceId: (a.billId ?? a.transactionId) as string,
      }));

    const currency = s.discrepancy.currency ?? s.currency;
    const scope = contract ? `contract:${contract.id}` : provider ? `provider:${provider.id}` : `alert:${s.id}`;

    out.set(s.id, {
      groupKey: `${scope}|${s.discrepancy.type}`,
      context: {
        provider: provider ? { id: provider.id, name: provider.name } : null,
        contract: contract ? { id: contract.id, name: contract.name } : null,
        period,
        amounts: {
          currency,
          expected: money(s.discrepancy.expectedAmount ?? text(evidence, 'contracted')),
          billed: money(text(evidence, 'billed') ?? bill?.totalAmount ?? null),
          debited: money(text(evidence, 'debited') ?? (transaction ? s.discrepancy.actualAmount : null)),
          difference: money(s.discrepancy.deltaAmount),
        },
        documents,
        bill: bill ? { id: bill.id } : null,
        transaction: transaction ? { id: transaction.id } : null,
      },
    });
  }
  return out;
}
