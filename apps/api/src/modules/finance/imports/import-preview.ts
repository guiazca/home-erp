import { BadRequestException, HttpException, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { pageSize, toCursorPage } from '../../../shared/cursor-page';
import { formatIso } from '../../../shared/dates';
import { toMoneyString } from '../../../shared/money';
import { firstMatchingRule } from '../categorization/rule-matcher';
import { suggestCardLine, type CardLineKind } from './card-lines';
import { declarationNeeded } from './declaration-rule';
import { reason, readStoredReason, type Reason } from './reason';
import { normalizeRows, toRows, type ColumnMapping, type NormalizedRecord } from './csv-parser';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { type StoragePort } from '../../../platform/storage/storage.port';
import { holdsLineOf } from './imported-lines';
import type { LinkCandidate } from './reconciliation';
import { assignLinkCandidates, type LedgerCandidate } from './reconciliation';
import { duplicateRule, type FileLine } from './duplicate-rule';
import { ruleContent, readStatement, storedLineErrors } from './import-reading';
import { CONVERTED_MAPPING, convertStatement } from './statement-rows';
import { detectStatementFormat } from './statement-format';
import { standingCopies } from './import-ledger-guards';
import { RULE_ORDER } from '../categorization/rule-order';
import { hiddenAccountIds, visibleByAccountField, type Viewer } from '../../../platform/visibility/holder-visibility';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** What the preview reads: the database and the stored file. */
const rereadLogger = new Logger('ImportPreview');

export interface PreviewPorts {
  prisma: PrismaService;
  storage: StoragePort;
}

export type DuplicateVerdict = 'EXACT' | 'PROBABLE' | 'NEW';

export interface PreviewRecord {
  id: string;
  lineNumber: number;
  date: string | null;
  amount: string | null;
  currency: string | null;
  description: string | null;
  externalId: string | null;
  verdict: DuplicateVerdict;
  /** A bank line that repeats a movement needs a declaration before it books. Card lines: see `cardCredit`. */
  declarationRequired: boolean;
  duplicateReason: Reason | null;
  duplicateOfId: string | null;
  errors: Reason[];
  suggestedCategoryId: string | null;
  suggestedCategoryName: string | null;
  /** Existing ledger movement proposed for "link" instead of "create". */
  linkCandidate: PreviewLinkCandidate | null;
  /**
   * A bank line that looks like a card payment already recorded: a suggestion to
   * link it to `linkTo` instead of importing the money again.
   */
  recordedCardPayment: { linkTo: string } | null;
  /** Positive lines of a credit card: a person must say what each one is. */
  cardCredit: {
    /** A positive card line that repeats needs a declaration only when it is chosen as a refund. */
    refundDeclarationRequired: boolean;
    suggestion: { kind: CardLineKind; reason: Reason } | null;
    /** A recorded payment this line can be linked to. A suggestion: never applied alone. */
    existingPayment: LinkCandidate | null;
  } | null;
}

/** A suggested link, with the manual movement it points to, so the person can compare. */
export interface PreviewLinkCandidate extends LinkCandidate {
  movement: { date: string; description: string; amount: string; currency: string };
}

/** Windows of the lookups, in days either side of a line's date. */
const SIMILAR_DAYS = 3;
const AROUND_DAYS = 5;
const DAY_MS = 86_400_000;

/** A posting of this account, with the date of the movement it belongs to. */
interface NearbyPosting {
  amount: Prisma.Decimal;
  currency: string;
  transactionId: string;
  date: Date;
}

/**
 * The postings of this account, of the given movements, whose amount is one of the
 * lines' amounts and whose movement is within `days` of some line's date: one query
 * for the whole statement. Each line then takes its own window with `inWindow`.
 */
async function nearbyPostings(
  prisma: PrismaService,
  accountId: string,
  lines: Array<{ parsedAmount: Prisma.Decimal; parsedDate: Date }>,
  days: number,
  transaction: Prisma.TransactionWhereInput,
): Promise<NearbyPosting[]> {
  if (lines.length === 0) return [];
  const times = lines.map((l) => l.parsedDate.getTime());
  const amounts = [...new Map(lines.map((l) => [l.parsedAmount.toString(), l.parsedAmount])).values()];
  const rows = await prisma.posting.findMany({
    where: {
      accountId,
      amount: { in: amounts },
      transaction: {
        ...transaction,
        date: {
          gte: new Date(Math.min(...times) - days * DAY_MS),
          lte: new Date(Math.max(...times) + days * DAY_MS),
        },
      },
    },
    select: { amount: true, currency: true, transactionId: true, transaction: { select: { date: true } } },
  });
  return rows.map((r) => ({ amount: r.amount, currency: r.currency, transactionId: r.transactionId, date: r.transaction.date }));
}

/** The postings of one line: the same amount, and a movement within `days` of the line's date. */
function inWindow(postings: NearbyPosting[], amount: Prisma.Decimal, date: Date, days: number): NearbyPosting[] {
  return postings.filter((p) => p.amount.equals(amount) && Math.abs(p.date.getTime() - date.getTime()) <= days * DAY_MS);
}

/** The same window, as the link candidates of a line keep them. */
function candidatesIn(postings: NearbyPosting[], amount: Prisma.Decimal, date: Date, days: number) {
  return inWindow(postings, amount, date, days).map((p) => ({ transactionId: p.transactionId, date: p.date }));
}

/**
 * Classifica cada registo. Nunca exclui em silêncio: um provável duplicado é
 * mostrado ao lado do registo que se parece com ele, e o humano decide.
 */
export async function buildPreview(
  ports: PreviewPorts,
  householdId: string,
  batchId: string,
  accountId: string,
  normalized: NormalizedRecord[],
): Promise<PreviewRecord[]> {
  const stored = await ports.prisma.importedRecord.findMany({
    where: { batchId },
    orderBy: { lineNumber: 'asc' },
  });

  const account = await ports.prisma.financialAccount.findFirst({
    where: { id: accountId, householdId },
    select: { type: true, currency: true },
  });
  const benefit = account?.type === 'MEAL_BENEFIT';
  const accountCurrency = account?.currency ?? '';
  const card = await ports.prisma.card.findFirst({
    where: { householdId, accountId },
    select: { id: true },
  });
  const file: FileLine[] = stored.map((r) => ({
    ...ruleContent(r, accountCurrency),
    lineNumber: r.lineNumber,
  }));
  const judge = duplicateRule(file, await standingCopies(ports.prisma, householdId, accountId, batchId, accountCurrency, stored));
  const rules = await ports.prisma.categorizationRule.findMany({
    where: { householdId, isActive: true },
    include: { category: { select: { id: true, name: true, type: true, isArchived: true } } },
    orderBy: RULE_ORDER,
  });

  // The lookups of every line are answered at once, one query per kind, then matched to each
  // line in memory with the window that line used alone (IMP-R03). Never one query per line.
  const dated = stored.filter(
    (r): r is typeof r & { parsedAmount: Prisma.Decimal; parsedDate: Date } => !!r.parsedAmount && !!r.parsedDate,
  );
  const similarPostings = await nearbyPostings(ports.prisma, accountId, dated, SIMILAR_DAYS, { householdId, status: COUNTED_STATUS });
  // The same test as before, per line: a movement in the line's own currency, free of this account's lines.
  const similarOf = new Map<string, { count: number; sameMoney: string[] }>();
  for (const record of dated) {
    const similar = inWindow(similarPostings, record.parsedAmount, record.parsedDate, SIMILAR_DAYS);
    // Only a movement in the line's own currency can be linked (TRC-019): the
    // confirmation refuses any other, so it must not be offered here either.
    const lineCurrency = (record.parsedCurrency ?? accountCurrency).toUpperCase();
    const sameMoney =
      similar.length > 0 && lineCurrency === accountCurrency.toUpperCase()
        ? [...new Set(similar.filter((p) => p.currency.toUpperCase() === lineCurrency).map((p) => p.transactionId))]
        : [];
    similarOf.set(record.id, { count: similar.length, sameMoney });
  }
  const allSameMoney = [...new Set([...similarOf.values()].flatMap((s) => s.sameMoney))];
  // A movement that already holds a line of this account cannot take another.
  const freeMovements = new Map(
    (allSameMoney.length
      ? await ports.prisma.transaction.findMany({
          where: { householdId, id: { in: allSameMoney }, NOT: holdsLineOf(accountId) },
          select: { id: true, date: true },
        })
      : []
    ).map((t) => [t.id, t]),
  );
  // Card payments: positive lines of a card account, negative lines of a bank account.
  const paymentSide = card
    ? dated.filter((r) => r.parsedAmount.greaterThan(0))
    : benefit
      ? []
      : dated.filter((r) => r.parsedAmount.isNegative());
  const paymentPostings = await nearbyPostings(ports.prisma, accountId, paymentSide, AROUND_DAYS, {
    householdId,
    kind: 'CARD_PAYMENT',
    status: COUNTED_STATUS,
    NOT: holdsLineOf(accountId),
  });

  const underOtherIdentifier = new Set<string>();
  const results: PreviewRecord[] = [];
  // One lookup per line, not a scan of the whole statement for each stored record (IMP-R03).
  const sourceByLine = new Map(normalized.map((n) => [n.lineNumber, n]));
  // Candidates are shared out after every line was read: one movement, one line.
  type Wanted = Parameters<typeof assignLinkCandidates>[0];
  const links: Wanted = [];
  const cardSide: Wanted = [];
  const bankSide: Wanted = [];

  for (const record of stored) {
    const source = sourceByLine.get(record.lineNumber);
    const judgement = judge(record.id);
    let verdict: DuplicateVerdict = 'NEW';
    let why: Reason | null = judgement.identifierWarning;
    let duplicateOfId: string | null = null;
    const wanted = (list: Wanted, candidates: LedgerCandidate[]) => {
      if (candidates.length > 0) {
        list.push({
          recordId: record.id,
          lineNumber: record.lineNumber,
          date: record.parsedDate!,
          candidates,
        });
      }
    };

    if (judgement.doubt?.needsDeclaration) underOtherIdentifier.add(record.id);

    // 1. A mesma regra da confirmação: contagem de linhas iguais e identificador.
    if (judgement.duplicate) {
      verdict = 'EXACT';
      why = judgement.duplicate.reason;
      duplicateOfId = judgement.duplicate.of;
    } else if (judgement.doubt) {
      verdict = 'PROBABLE';
      why = judgement.doubt.reason;
      duplicateOfId = judgement.doubt.of;
    }

    // 3. Sinal fraco: mesmo valor na mesma conta numa janela de 3 dias.
    //    Só sugere; nunca decide. Dois cafés de 2,50 no mesmo dia são
    //    legítimos e não podem ser apagados por heurística.
    const similar = verdict !== 'EXACT' && record.parsedAmount && record.parsedDate ? similarOf.get(record.id) : undefined;
    if (similar && record.parsedAmount && record.parsedDate) {
      if (similar.count > 0) {
        const free = similar.sameMoney.flatMap((id) => {
          const t = freeMovements.get(id);
          return t ? [t] : [];
        });
        wanted(
          links,
          free.map((t) => ({ transactionId: t.id, date: t.date })),
        );
        if (verdict === 'NEW') {
          verdict = 'PROBABLE';
          why = reason('IMPORT_REASON_SAME_AMOUNT_NEARBY');
        }
      }
    }

    // Sugestão de categoria por regra determinística.
    let suggestedCategoryId: string | null = null;
    let suggestedCategoryName: string | null = null;
    // A rule for a shop's purchases says nothing about money coming back from it.
    const sideType = record.parsedAmount?.isNegative() ? 'EXPENSE' : 'INCOME';
    const matchedRule = firstMatchingRule(
      rules.filter((r) => r.category.type === sideType && !r.category.isArchived),
      record.parsedDescription ?? '',
    );
    if (matchedRule) {
      suggestedCategoryId = matchedRule.category.id;
      suggestedCategoryName = matchedRule.category.name;
    }

    // A positive (or zero) line of a card account is a credit the person classifies: its declaration
    // is `cardCredit.refundDeclarationRequired`. A card expense keeps the bank rule (confirmation
    // discards an exact repeat unless it is declared). Same split as the confirmation's isCardCredit.
    const cardCreditLine = card !== null && record.parsedAmount !== null && !record.parsedAmount.isNegative();
    let cardCredit: PreviewRecord['cardCredit'] = null;
    if (card && record.parsedAmount?.greaterThan(0) && record.parsedDate) {
      const recorded = candidatesIn(paymentPostings, record.parsedAmount, record.parsedDate, AROUND_DAYS);
      // A line already imported is offered nothing; the rest is filled in below.
      if (verdict !== 'EXACT') wanted(cardSide, recorded);
      cardCredit = { refundDeclarationRequired: false, suggestion: null, existingPayment: null };
    }

    if (verdict !== 'EXACT' && !card && !benefit && record.parsedAmount?.isNegative() && record.parsedDate) {
      wanted(bankSide, candidatesIn(paymentPostings, record.parsedAmount, record.parsedDate, AROUND_DAYS));
    }

    results.push({
      recordedCardPayment: null,
      cardCredit,
      id: record.id,
      lineNumber: record.lineNumber,
      date: record.parsedDate ? formatIso(record.parsedDate) : null,
      amount: record.parsedAmount ? toMoneyString(record.parsedAmount.toString()) : null,
      currency: record.parsedCurrency,
      description: record.parsedDescription,
      externalId: record.externalId,
      verdict,
      // The same money under another bank identifier books only when declared (financial audit, FIN-006).
      declarationRequired: !cardCreditLine && (declarationNeeded(verdict, null) || judgement.doubt?.needsDeclaration === true),
      duplicateReason: why,
      duplicateOfId,
      errors: source?.errors ?? [],
      suggestedCategoryId,
      suggestedCategoryName,
      linkCandidate: null,
    });
  }

  // A card payment is first offered as such; the generic link takes what is left of it.
  const existingPayments = assignLinkCandidates(cardSide);
  const recordedPayments = assignLinkCandidates(bankSide, 5);
  const claimedBy = new Map<string, string>();
  for (const [recordId, c] of [...existingPayments, ...recordedPayments]) claimedBy.set(c.transactionId, recordId);
  const linkCandidates = assignLinkCandidates(
    links.map((l) => ({
      ...l,
      candidates: l.candidates.filter((c) => (claimedBy.get(c.transactionId) ?? l.recordId) === l.recordId),
    })),
  );

  // What the person compares before linking: the movement's description. The amount and
  // currency are the line's, which the candidate already matches (same account, value, money).
  const offered = [...linkCandidates.values()].map((c) => c.transactionId);
  const movements = new Map(
    (offered.length
      ? await ports.prisma.transaction.findMany({
          where: { householdId, id: { in: offered } },
          select: { id: true, date: true, description: true },
        })
      : []
    ).map((t) => [t.id, t]),
  );

  return results.map((r) => {
    const existingPayment = existingPayments.get(r.id) ?? null;
    const recorded = recordedPayments.get(r.id);
    const candidate = linkCandidates.get(r.id);
    const movement = candidate && movements.get(candidate.transactionId);
    return {
      ...r,
      linkCandidate:
        candidate && movement
          ? {
              ...candidate,
              movement: {
                date: formatIso(movement.date),
                description: movement.description,
                amount: r.amount ?? '',
                currency: r.currency ?? accountCurrency,
              },
            }
          : null,
      recordedCardPayment: recorded ? { linkTo: recorded.transactionId } : null,
      cardCredit: r.cardCredit && {
        refundDeclarationRequired: declarationNeeded(r.verdict, 'REFUND') || underOtherIdentifier.has(r.id),
        existingPayment,
        suggestion: r.verdict === 'EXACT' ? null : suggestCardLine(r.description, existingPayment !== null),
      },
    };
  });
}

export async function getPreview(
  ports: PreviewPorts,
  householdId: string,
  batchId: string,
  viewer: Viewer,
  filters: { limit?: number; cursor?: string } = {},
) {
  // A batch of a hidden account is not found, as if it did not exist (ADR-0050).
  const hidden = await hiddenAccountIds(ports.prisma, householdId, viewer);
  const batch = await ports.prisma.importBatch.findFirst({
    where: { id: batchId, householdId, ...visibleByAccountField(hidden) },
    include: {
      account: { select: { id: true, name: true, currency: true } },
    },
  });
  if (!batch) throw new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' });
  if (!batch.accountId) throw new BadRequestException({ messageCode: 'IMPORT_NO_ACCOUNT' });

  const records = await ports.prisma.importedRecord.findMany({
    where: { batchId },
    orderBy: { lineNumber: 'asc' },
  });

  const normalized: NormalizedRecord[] = records.map((r) => ({
    lineNumber: r.lineNumber,
    raw: r.rawData as Record<string, string>,
    date: r.parsedDate,
    amount: r.parsedAmount?.toString() ?? null,
    currency: r.parsedCurrency,
    description: r.parsedDescription,
    externalId: r.externalId,
    fingerprint: r.fingerprint ?? '',
    errors: [],
  }));

  // Line errors are not stored: they are read again from the preserved file.
  const reread = await rereadErrors(ports, householdId, batch, batch.account?.currency ?? '');
  for (const line of normalized) {
    line.errors = storedLineErrors(line, batch.account?.currency ?? '', reread.get(line.lineNumber) ?? []);
  }

  const preview = await buildPreview(ports, householdId, batchId, batch.accountId, normalized);
  // The whole batch is analysed above (duplicates depend on every line); only the
  // page of lines is returned. A cursor that is not a line of this batch, of any
  // household, answers an empty page: it says nothing about the other lines.
  const limit = pageSize(filters.limit);
  const index = filters.cursor ? preview.findIndex((r) => r.id === filters.cursor) : -1;
  const rest = filters.cursor && index === -1 ? [] : preview.slice(index + 1);
  const page = toCursorPage(rest.slice(0, limit + 1), limit);
  const pageIds = new Set(page.items.map((r) => r.id));

  const byRecord = await destinations(
    ports,
    householdId,
    records.filter((r) => pageIds.has(r.id)),
  );

  return {
    batchId,
    account: batch.account,
    status: batch.status,
    records: page.items.map((r) => ({
      ...r,
      destination: byRecord.get(r.id)!,
    })),
    nextCursor: page.nextCursor,
  };
}

/**
 * What became of each line (TRC-008): whether it was imported and the movement
 * it stands for. A link prevails: reconciling moves lines to a new movement.
 * Why a line was not imported: the reason of the last confirmation that refused
 * or skipped it. Lines confirmed before this was stored have none.
 */
export async function destinations(
  ports: PreviewPorts,
  householdId: string,
  records: Array<{
    id: string;
    isImported: boolean;
    refusal: 'REFUSED' | 'SKIPPED' | null;
    refusalReason: string | null;
  }>,
) {
  const ids = records.map((r) => r.id);
  const [own, linked] = await Promise.all([
    ports.prisma.transaction.findMany({
      where: { householdId, importedRecordId: { in: ids } },
      select: { id: true, status: true, importedRecordId: true },
    }),
    ports.prisma.importedRecordLink.findMany({
      where: {
        householdId,
        importedRecordId: { in: ids },
        transaction: { householdId },
      },
      select: {
        importedRecordId: true,
        transaction: { select: { id: true, status: true } },
      },
    }),
  ]);
  const movements = new Map(own.map((t) => [t.importedRecordId!, { id: t.id, status: t.status }]));
  for (const l of linked)
    movements.set(l.importedRecordId, {
      id: l.transaction.id,
      status: l.transaction.status,
    });
  return new Map(
    records.map((r) => {
      const transaction = movements.get(r.id) ?? null;
      // Only a line that is neither imported nor standing for a movement has a refusal to show.
      const refused = !r.isImported && !transaction && r.refusal;
      return [
        r.id,
        {
          imported: r.isImported,
          transaction,
          refusal: refused ? { kind: refused, reason: readStoredReason(r.refusalReason) } : null,
        },
      ];
    }),
  );
}

/**
 * The errors of each line as the preview first reported them, from the original
 * file and the stored mapping. Empty when the file cannot be read back or is not
 * the one uploaded; the stored values then still mark what cannot be imported.
 */
export async function rereadErrors(
  ports: PreviewPorts,
  householdId: string,
  batch: {
    accountId: string | null;
    fileId: string | null;
    columnMapping: Prisma.JsonValue;
  },
  accountCurrency: string,
): Promise<Map<number, Reason[]>> {
  const none = new Map<number, Reason[]>();
  if (!batch.fileId) return none;
  const file = await ports.prisma.fileObject.findFirst({
    where: { id: batch.fileId, householdId },
    select: { storageKey: true, sha256: true, textEncoding: true },
  });
  if (!file) return none;
  // A stored original that cannot be read, or whose bytes no longer match the recorded
  // checksum, leaves the lines unchecked. That is logged, so it is not mistaken for a clean file
  // (senior review, IMP-R21). The log names the file id only, never its content.
  let bytes: Buffer;
  try {
    bytes = await ports.storage.get(householdId, file.storageKey);
  } catch {
    rereadLogger.warn(`Stored original of file ${batch.fileId} could not be read; its lines were not re-checked.`);
    return none;
  }
  if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    rereadLogger.warn(`Stored original of file ${batch.fileId} does not match its recorded checksum; its lines were not re-checked.`);
    return none;
  }
  let content: string;
  try {
    // Files stored before the encoding was kept are UTF-8 text.
    content = file.textEncoding ? new TextDecoder(file.textEncoding).decode(bytes) : bytes.toString('utf8');
  } catch {
    return none;
  }

  // An old file the current reader rejects must not fail the preview either.
  try {
    // OFX and PDF were converted to CSV when the batch was created (IMP-R01): the stored file is
    // the original, so it is converted the same way again, and read with the converted mapping.
    const converted = await convertStatement(detectStatementFormat(bytes), { bytes, content }, accountCurrency);
    const mapping = converted ? CONVERTED_MAPPING : (batch.columnMapping as unknown as ColumnMapping);
    const { records, table, brazil } = readStatement(converted ? converted.content : content, mapping);
    const rows = brazil ? brazil.rows : toRows(table ? table.records : records).rows;
    const lines = normalizeRows(rows, brazil ? brazil.mapping : mapping, batch.accountId!, accountCurrency);
    return new Map(lines.map((l) => [l.lineNumber, l.errors]));
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    return none;
  }
}
