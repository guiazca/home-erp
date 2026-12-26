import {
  assertAccountIdsVisible,
  hiddenAccountIds,
  visibleByAccountField,
  type Viewer,
} from '../../../platform/visibility/holder-visibility';
import { CardsService } from '../cards/cards.service';
import { TransactionsService } from '../transactions/transactions.service';
import { type CardLineKind } from './card-lines';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { logFailure } from '../../../shared/log-failure';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { newId } from '../../../shared/id';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { negate } from '../../../shared/money';
import {
  columnProblem,
  dateFormatContradiction,
  fingerprint,
  normalizeRows,
  thousandsLookalikeLines,
  toRows,
  type ColumnMapping,
  type NormalizedRecord,
} from './csv-parser';
import { checkStatement, statementCurrency } from './millennium-bcp';
import { refusedLinesWarnings, skippedLines, type SkippedLine } from './line-accounting';
import { BRAZIL_BANK_LABEL, brazilWarnings } from './brazil-banks';
import { STORAGE_PORT, type StoragePort } from '../../../platform/storage/storage.port';
import { fileDuplicateRule, type FileLine } from './duplicate-rule';
import { assertReversible, ensureTopUpCategory } from '../benefit-cards/benefit-cards.service';
import {
  auditDeclaration,
  countLine,
  lockAccountRow,
  lockImportQueues,
  lockMovement,
  recordedNear,
  standingCopies,
  LINE_TRANSACTION,
  type FileRule,
} from './import-ledger-guards';
import { linkRecord } from './import-linking';
import { refusalMessage } from '../../../shared/error-catalog';
import { reason, reasonOfRefusal, reasonText, storeReason, type Reason } from './reason';
import { cardPaymentsFrom, importCardPayment } from './import-card-payments';
import { checkStatementFile, type DetectedFormat } from './statement-format';
import { CONVERTED_MAPPING, convertStatement } from './statement-rows';
import { buildPreview, getPreview, type DuplicateVerdict, type PreviewLinkCandidate, type PreviewRecord } from './import-preview';
import {
  MAX_PHYSICAL_LINES,
  MAX_STATEMENT_ROWS,
  assertStorableText,
  readStatement,
  ruleContent,
  statementBytes,
  withoutQuotes,
  type StatementEncoding,
} from './import-reading';
import { actorTypeOf } from '../../../shared/audit-actor';
export type { DuplicateVerdict, PreviewLinkCandidate, PreviewRecord, StatementEncoding };

/**
 * Importação de extratos.
 *
 * O pipeline é vinculativo:
 *
 *   ficheiro → registo original (IMUTÁVEL) → normalização → deduplicação
 *   → PRÉ-VISUALIZAÇÃO → confirmação humana → transações
 *
 * Nada é persistido como transação antes da confirmação. Os registos originais
 * são guardados sempre, mesmo que a importação seja abandonada — é o que
 * permite reconstruir e reprocessar mais tarde sem voltar ao banco.
 */

export interface ImportLineError {
  recordId: string;
  /** The catalog text of the refusal, as the person reads it. */
  message: string;
  /** The same refusal as a catalog code and its values. */
  reason: Reason;
}

export interface ConfirmResult {
  imported: number;
  /** Selections that booked nothing: always `errors` plus `skippedLines`. */
  skipped: number;
  /** Refused, with what the person can do about it. The batch stays open. */
  errors: ImportLineError[];
  /** Nothing left to do: the line had already been imported. */
  skippedLines: Array<{ recordId: string; reason: Reason }>;
}

/** Rows written per statement. */
const RECORD_BLOCK = 500;

/**
 * One line, one selection. A line chosen twice would be counted as imported and as
 * skipped, and its refusal would be stored on a line that was in fact imported (IMP-R14).
 * Refused before anything is booked.
 */
export function assertDistinctRecords(selections: Array<{ recordId: string }>): void {
  const seen = new Set<string>();
  for (const selection of selections) {
    if (seen.has(selection.recordId)) throw new BadRequestException({ messageCode: 'IMPORT_SELECTION_REPEATED' });
    seen.add(selection.recordId);
  }
}

/**
 * How the batch closes after a confirmation. It stays previewed while any line is still
 * refused, and only then is its status change audited: a batch that stays as it was
 * records no change (IMP-R14).
 */
export function closingUpdate(stillRefused: number): {
  data: { status: 'PREVIEWED' } | { status: 'CONFIRMED'; confirmedAt: Date };
  changedFields: string[];
} {
  return stillRefused > 0
    ? { data: { status: 'PREVIEWED' }, changedFields: [] }
    : { data: { status: 'CONFIRMED', confirmedAt: new Date() }, changedFields: ['status'] };
}
/** The type stored for the original, by what its bytes proved to be (FIN-016). Unrecognised text is read as CSV. */
const STORED_AS: Record<DetectedFormat, { format: string; mime: string }> = {
  ofx: { format: 'ofx', mime: 'application/x-ofx' },
  pdf: { format: 'pdf', mime: 'application/pdf' },
  text: { format: 'csv', mime: 'text/csv' },
  binary: { format: 'csv', mime: 'text/csv' },
};

/** A large statement needs more than the default five seconds (IMP-R03). */
const IMPORT_TRANSACTION = { timeout: 60_000 };

@Injectable()
export class ImportsService implements OnModuleInit {
  private readonly logger = new Logger(ImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly cards: CardsService,
    private readonly transactions: TransactionsService,
  ) {}

  /**
   * Recebe o ficheiro, guarda os registos originais e devolve a
   * pré-visualização. NÃO cria transações.
   */
  async createBatch(
    householdId: string,
    raw: {
      accountId: string;
      filename: string;
      content?: string;
      contentBase64?: string;
      encoding?: StatementEncoding;
      mapping: ColumnMapping;
      adapter?: string;
    },
  ): Promise<{
    batchId: string;
    headers: string[];
    records: PreviewRecord[];
    summary: unknown;
    warnings: Reason[];
    /** Recognised bank layout, or null for generic/Millennium files. */
    detectedBank: { code: string; label: string } | null;
    /** Physical lines of the file. Each one is a record or one of `skippedLines`. */
    physicalLines: number;
    /** Lines that are not records, with the reason. Only returned here: not persisted. */
    skippedLines: SkippedLine[];
  }> {
    // The bytes are the original file (IMP-021); the text is what they decode to.
    const statement = statementBytes(raw);
    const format = checkStatementFile(raw.filename, statement.bytes);
    // Unrecognised bytes keep the CSV reader's line-by-line refusals (IMP-016); only a known type that disagrees is refused here.
    if (!format.ok && format.code !== 'IMPORT_FORMAT_UNRECOGNISED') {
      throw new BadRequestException({ messageCode: format.code, messageParams: format.params });
    }
    const detected: DetectedFormat = format.ok ? format.format : 'text';
    const account = await this.prisma.financialAccount.findFirst({
      where: { id: raw.accountId, householdId },
      select: { id: true, currency: true, status: true, type: true },
    });
    if (!account) throw new NotFoundException({ messageCode: 'IMPORT_ACCOUNT_NOT_FOUND' });
    if (account.status !== 'ACTIVE') {
      throw new BadRequestException({ messageCode: 'IMPORT_ACCOUNT_ARCHIVED' });
    }
    // OFX and PDF become the CSV the importer reads, with the same review before anything is posted (issue #282).
    const converted = await convertStatement(detected, statement, account.currency);
    const input = converted ? { ...raw, content: converted.content, mapping: CONVERTED_MAPPING } : { ...raw, content: statement.content };

    assertStorableText(input);
    // Every line is reported back, so their number is bounded too.
    if (input.content.split(/\r\n|\r|\n/, MAX_PHYSICAL_LINES + 2).length > MAX_PHYSICAL_LINES + 1) {
      throw new BadRequestException({ messageCode: 'IMPORT_FILE_TOO_MANY_LINES', messageParams: { max: MAX_PHYSICAL_LINES } });
    }

    const { records, table, brazil } = readStatement(input.content, input.mapping);
    const generic = brazil ? null : toRows(table ? table.records : records);
    const headers = brazil ? brazil.headers : generic!.headers;
    const rows = brazil ? brazil.rows : generic!.rows;
    const mapping = brazil ? brazil.mapping : input.mapping;
    if (generic?.header?.error) {
      throw new BadRequestException({
        messageCode: 'IMPORT_HEADER_UNREADABLE',
        messageParams: { line: generic.header.lineNumber, error: reasonText(generic.header.error) },
      });
    }

    if (rows.length === 0) {
      throw new BadRequestException({ messageCode: 'IMPORT_NO_DATA_ROWS' });
    }
    if (rows.length > MAX_STATEMENT_ROWS) {
      throw new BadRequestException({ messageCode: 'IMPORT_FILE_TOO_MANY_ROWS' });
    }

    const problem = columnProblem(headers, mapping);
    if (problem) throw new BadRequestException({ messageCode: problem.code, messageParams: problem.messageParams });
    if (!mapping.amount && !mapping.debit && !mapping.credit) {
      throw new BadRequestException({ messageCode: 'IMPORT_AMOUNT_COLUMN_REQUIRED' });
    }

    // A recognised statement states its currency: booking reais as euros would be
    // a silent conversion at 1:1.
    if (brazil && brazil.currency !== account.currency.toUpperCase()) {
      throw new BadRequestException({
        messageCode: 'IMPORT_STATEMENT_CURRENCY_MISMATCH',
        messageParams: { statementCurrency: brazil.currency, accountCurrency: account.currency },
      });
    }

    const declared = table ? statementCurrency(table) : null;
    // Millennium statements MUST have explicit currency metadata to prevent silent 1:1 conversions (IMP-015)
    if (table && !declared) {
      throw new BadRequestException({ messageCode: 'IMPORT_STATEMENT_CURRENCY_MISSING' });
    }
    if (declared && declared !== account.currency.toUpperCase()) {
      throw new BadRequestException({
        messageCode: 'IMPORT_STATEMENT_DECLARED_CURRENCY_MISMATCH',
        messageParams: { statementCurrency: declared.slice(0, 20), accountCurrency: account.currency },
      });
    }

    // A file whose dates contradict the declared day/month order is not read at all (senior review, 01 IMP-R06).
    const contradicting = dateFormatContradiction(rows, mapping);
    if (contradicting !== null) {
      throw new BadRequestException({ messageCode: 'IMPORT_DATE_FORMAT_CONTRADICTS', messageParams: { line: contradicting } });
    }
    const normalized = normalizeRows(rows, mapping, account.id, account.currency);
    const lookalikes = thousandsLookalikeLines(normalized, account.currency);

    // Hash do ficheiro: reimportar o mesmo ficheiro é detetável de imediato.
    const fileHash = createHash('sha256').update(statement.bytes).digest('hex');

    // Same file already imported into this account? Warn, never block: the duplicate
    // rule on the lines decides what is booked, not the stored fingerprint (IMP-R13).
    const previous = await this.prisma.importBatch.findFirst({
      where: {
        householdId,
        accountId: account.id,
        file: { is: { householdId, sha256: fileHash } },
      },
      select: { createdAt: true },
      orderBy: { createdAt: 'desc' },
    });

    const batchId = newId();

    // Preserve the original file (ADR-0010). The physical key is generated
    // here, never derived from the uploaded name (invariant I10).
    const original = statement.bytes;
    const fileId = newId();
    const storageKey = newId();
    await this.storage.put(householdId, storageKey, original);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.fileObject.create({
          data: {
            id: fileId,
            householdId,
            storageKey,
            originalName: input.filename,
            mimeDeclared: STORED_AS[detected].mime,
            sizeBytes: original.length,
            sha256: fileHash,
            textEncoding: statement.encoding,
          },
        });
        await tx.importBatch.create({
          data: {
            id: batchId,
            householdId,
            accountId: account.id,
            fileId,
            format: STORED_AS[detected].format,
            adapter: input.adapter ?? 'generic-csv',
            status: 'PARSED',
            totalRecords: normalized.length,
            columnMapping: {
              ...mapping,
              filename: input.filename,
              fileHash,
            },
          },
        });

        // One statement per block of rows, not one round trip per row (senior review, 01 IMP-R03).
        const rows = normalized.map((record) => ({
          id: newId(),
          batchId,
          // A linha original, preservada integralmente. Imutável.
          rawData: record.raw,
          lineNumber: record.lineNumber,
          externalId: record.externalId && withoutQuotes(record.externalId),
          parsedDate: record.date,
          parsedAmount: record.amount ? new Prisma.Decimal(record.amount) : null,
          parsedCurrency: record.currency,
          parsedDescription: record.description,
          // The stored text keeps its quotes; what is compared does not.
          fingerprint: fingerprint({
            accountId: account.id,
            date: record.date,
            amount: record.amount,
            description: record.description && withoutQuotes(record.description),
          }),
        }));
        for (let offset = 0; offset < rows.length; offset += RECORD_BLOCK) {
          await tx.importedRecord.createMany({ data: rows.slice(offset, offset + RECORD_BLOCK) });
        }
      }, IMPORT_TRANSACTION);
    } catch (error) {
      // Do not leave an orphan blob when the database write fails. A failed cleanup
      // is logged (message only) and must not hide the error that made the write fail.
      await this.storage.delete(householdId, storageKey).catch(logFailure(this.logger, 'orphan file cleanup failed'));
      throw error;
    }

    const skipped = skippedLines(records, brazil ? brazil.headerLineNumber : generic!.header!.lineNumber, rows, brazil?.notes);

    let preview: PreviewRecord[];
    try {
      preview = await this.buildPreview(householdId, batchId, account.id, normalized);
    } catch (error) {
      // The batch and its lines are kept, but not left looking as if still being read.
      await this.prisma.importBatch
        .updateMany({ where: { id: batchId, householdId }, data: { status: 'FAILED' } })
        .catch(logFailure(this.logger, 'import preview failure not recorded'));
      throw error;
    }

    await this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status: 'PREVIEWED',
        duplicateRecords: preview.filter((r) => r.verdict !== 'NEW').length,
      },
    });

    return {
      batchId,
      headers,
      detectedBank: brazil ? { code: brazil.bank, label: BRAZIL_BANK_LABEL[brazil.bank] } : null,
      warnings: [
        ...(previous ? [reason('IMPORT_WARNING_PREVIOUS_LOAD', { date: previous.createdAt.toISOString().slice(0, 10) })] : []),
        ...refusedLinesWarnings(skipped),
        ...(lookalikes.length > 0
          ? [
              reason('IMPORT_WARNING_AMOUNT_THOUSANDS_LOOKALIKE', {
                lines: lookalikes.slice(0, 10).join(', '),
                count: lookalikes.length,
                currency: account.currency,
              }),
            ]
          : []),
        ...(table ? checkStatement(table, account.currency) : []),
        ...(brazil ? brazilWarnings(brazil, account.currency) : []),
      ],
      physicalLines: records.reduce((total, r) => total + r.lines.length, 0),
      skippedLines: skipped,
      records: preview,
      summary: {
        total: preview.length,
        exactDuplicates: preview.filter((r) => r.verdict === 'EXACT').length,
        probableDuplicates: preview.filter((r) => r.verdict === 'PROBABLE').length,
        withErrors: preview.filter((r) => r.errors.length > 0).length,
        importable: preview.filter((r) => r.verdict === 'NEW' && r.errors.length === 0).length,
      },
    };
  }

  /** Classifies each stored record for the preview; the logic lives in import-preview.ts. */
  private buildPreview(householdId: string, batchId: string, accountId: string, normalized: NormalizedRecord[]): Promise<PreviewRecord[]> {
    return buildPreview({ prisma: this.prisma, storage: this.storage }, householdId, batchId, accountId, normalized);
  }

  /** Lote visível se a conta a que pertence for visível (ADR-0050). */
  async assertBatchVisible(householdId: string, batchId: string, viewer: Viewer): Promise<void> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId, ...visibleByAccountField(hidden) },
      select: { id: true },
    });
    if (!batch) throw new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' });
  }

  /** Conta de destino de uma importação tem de ser visível. */
  assertAccountVisible(householdId: string, accountId: string, viewer: Viewer): Promise<void> {
    return assertAccountIdsVisible(this.prisma, householdId, [accountId], viewer);
  }

  async getPreview(householdId: string, batchId: string, viewer: Viewer, filters: { limit?: number; cursor?: string } = {}) {
    return getPreview({ prisma: this.prisma, storage: this.storage }, householdId, batchId, viewer, filters);
  }

  /** Progress is written every this many lines, not once per line. */
  private static readonly PROGRESS_EVERY = 25;

  /**
   * Starts the confirmation in the background (#157). A long batch must not hold the
   * HTTP request until the proxy gives up: the caller waits a while, then answers with
   * the state, and the result stays readable afterwards. Only one run per batch: a
   * second start while one runs is refused instead of racing it.
   */
  async startConfirm(
    householdId: string,
    batchId: string,
    selections: Parameters<ImportsService['confirm']>[2],
    actorId?: string,
    afterConfirm?: () => Promise<unknown>,
  ): Promise<{ run: Promise<ConfirmResult> }> {
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId },
      select: { status: true },
    });
    if (!batch) throw new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' });
    if (batch.status === 'CONFIRMED') throw new BadRequestException({ messageCode: 'IMPORT_ALREADY_CONFIRMED' });
    assertDistinctRecords(selections);
    const claimed = await this.prisma.importBatch.updateMany({
      // The status is part of the claim: a run that finished since the read above closed the batch (FIN-015).
      where: { id: batchId, householdId, status: { not: 'CONFIRMED' }, confirmationState: { not: 'RUNNING' } },
      data: {
        confirmationState: 'RUNNING',
        confirmationTotal: selections.length,
        confirmationDone: 0,
        confirmationStartedAt: new Date(),
        confirmationError: null,
        confirmationResult: Prisma.DbNull,
      },
    });
    if (claimed.count === 0) {
      const now = await this.prisma.importBatch.findFirst({ where: { id: batchId, householdId }, select: { status: true } });
      if (now?.status === 'CONFIRMED') throw new BadRequestException({ messageCode: 'IMPORT_ALREADY_CONFIRMED' });
      throw new ConflictException({ messageCode: 'IMPORT_CONFIRMATION_RUNNING' });
    }
    const run = this.confirmInBackground(householdId, batchId, selections, actorId, afterConfirm);
    // The caller decides whether to wait; a failure is stored on the batch either way.
    run.catch(() => undefined);
    return { run };
  }

  private async confirmInBackground(
    householdId: string,
    batchId: string,
    selections: Parameters<ImportsService['confirm']>[2],
    actorId?: string,
    afterConfirm?: () => Promise<unknown>,
  ): Promise<ConfirmResult> {
    // Runs once, whichever path gets there first.
    let reaudited = false;
    const reaudit = async () => {
      if (!afterConfirm || reaudited) return;
      reaudited = true;
      await afterConfirm();
    };
    try {
      const result = await this.confirm(householdId, batchId, selections, actorId, async (processed) => {
        if (processed % ImportsService.PROGRESS_EVERY !== 0) return;
        await this.prisma.importBatch.updateMany({
          where: { id: batchId, householdId },
          data: { confirmationDone: processed },
        });
      });
      // Before DONE: a failed re-audit must leave the batch FAILED, not confirmed (IMP-R20).
      await reaudit();
      await this.prisma.importBatch.updateMany({
        where: { id: batchId, householdId },
        data: {
          confirmationState: 'DONE',
          confirmationDone: selections.length,
          confirmationResult: result as unknown as Prisma.InputJsonValue,
        },
      });
      return result;
    } catch (error) {
      // The lines booked before the failure already moved money: the re-audit still runs (IMP-R08).
      await reaudit().catch(logFailure(this.logger, 're-audit after failed import not run'));
      const response = error instanceof HttpException ? (error.getResponse() as { messageCode?: unknown }) : null;
      const code = typeof response?.messageCode === 'string' ? response.messageCode : 'IMPORT_CONFIRMATION_FAILED';
      await this.prisma.importBatch
        .updateMany({
          where: { id: batchId, householdId },
          data: { confirmationState: 'FAILED', confirmationError: code },
        })
        .catch(logFailure(this.logger, 'import confirmation failure not recorded'));
      throw error;
    }
  }

  /**
   * A confirmation still marked as running when the process starts cannot be
   * finished by anyone: mark it interrupted. Starting it again is safe, because
   * lines already imported are skipped.
   */
  async onModuleInit(): Promise<void> {
    await this.prisma.importBatch
      .updateMany({
        where: { confirmationState: 'RUNNING' },
        data: { confirmationState: 'FAILED', confirmationError: 'IMPORT_CONFIRMATION_INTERRUPTED' },
      })
      .catch(logFailure(this.logger, 'interrupted import confirmations not marked'));
  }

  /** The state of the batch's confirmation, for whoever asks: after a reload too. */
  async getConfirmation(householdId: string, batchId: string, viewer: Viewer) {
    await this.assertBatchVisible(householdId, batchId, viewer);
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId },
      select: {
        confirmationState: true,
        confirmationTotal: true,
        confirmationDone: true,
        confirmationError: true,
        confirmationResult: true,
      },
    });
    if (!batch) throw new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' });
    return {
      state: batch.confirmationState,
      total: batch.confirmationTotal,
      done: batch.confirmationDone,
      error: batch.confirmationError,
      result: batch.confirmationState === 'DONE' ? (batch.confirmationResult as ConfirmResult | null) : null,
    };
  }

  /**
   * Confirma a importação e cria as transações dos registos escolhidos.
   *
   * Idempotente: um registo já importado não é importado outra vez, mesmo que
   * volte a aparecer na lista.
   */
  async confirm(
    householdId: string,
    batchId: string,
    selections: Array<{
      recordId: string;
      categoryId?: string;
      linkToTransactionId?: string;
      /** Benefit cards only: what a positive line is. Never guessed. */
      benefitKind?: 'TOP_UP' | 'REVERSAL';
      reversalOfTransactionId?: string;
      /** The person states the line repeats an imported one and is another movement. */
      separateMovement?: boolean;
      /** The person states the line is not the payment or expense already recorded. */
      notRecordedMovement?: boolean;
      /** Credit cards only: what a positive line is. Never guessed. */
      cardLine?: CardLineKind;
      paymentFromAccountId?: string;
      statementId?: string;
      allowExcess?: boolean;
    }>,
    actorId?: string,
    /** Called with how many selections are done, before each one (#157 progress). */
    progress?: (processed: number) => Promise<void>,
  ): Promise<ConfirmResult> {
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId },
      select: { id: true, accountId: true, status: true, createdAt: true },
    });
    if (!batch) throw new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' });
    if (!batch.accountId) throw new BadRequestException({ messageCode: 'IMPORT_NO_ACCOUNT' });
    // A conta pode ter sido arquivada depois da pré-visualização: recusa antes
    // de importar o que quer que seja, em vez de falhar a meio do lote.
    const target = await this.prisma.financialAccount.findFirst({
      where: { id: batch.accountId, householdId },
      select: { status: true, type: true, currency: true },
    });
    if (!target) throw new NotFoundException({ messageCode: 'IMPORT_ACCOUNT_NOT_FOUND' });
    const isBenefit = target.type === 'MEAL_BENEFIT';
    if (target.status !== 'ACTIVE') {
      throw new BadRequestException({ messageCode: 'IMPORT_ACCOUNT_ARCHIVED' });
    }
    if (batch.status === 'CONFIRMED') {
      throw new BadRequestException({ messageCode: 'IMPORT_ALREADY_CONFIRMED' });
    }

    let imported = 0;
    // Each line is atomic on its own: a refused line is reported and the others go on.
    // Every selection ends in exactly one of the three.
    const errors: ImportLineError[] = [];
    const skippedLines: ConfirmResult['skippedLines'] = [];

    // The file's own lines: what the duplicate rule counts. Parsed values never change.
    const fileRows = await this.prisma.importedRecord.findMany({
      where: { batchId },
    });
    const file: FileLine[] = fileRows.map((r) => ({
      ...ruleContent(r, target.currency),
      lineNumber: r.lineNumber,
    }));
    // Built once: per line only the account's copies are read again.
    const fileRule = fileDuplicateRule(file);
    // Same result whatever the order of ticking: links first (they create nothing),
    // then plain lines and then declared separate movements, each in file order.
    // A declared line goes last so it never uses up the place of an undeclared one.
    const lineNumbers = new Map(file.map((l) => [l.id, l.lineNumber]));
    const rank = (s: (typeof selections)[number]) => (s.linkToTransactionId ? 0 : s.separateMovement ? 2 : 1);
    const ordered = [...selections].sort(
      (a, b) => rank(a) - rank(b) || (lineNumbers.get(a.recordId) ?? 0) - (lineNumbers.get(b.recordId) ?? 0),
    );

    // Why each selection did not book is kept on the line (TRC-008). A line that
    // booked, or was linked, loses any reason an earlier confirmation stored. Written even when
    // the loop aborts, so the lines already processed keep their reasons (senior review, 01 IMP-R08).
    const annotate = async (): Promise<void> => {
      const failed = new Map<string, { refusal: 'REFUSED' | 'SKIPPED'; refusalReason: string }>();
      for (const e of errors) failed.set(e.recordId, { refusal: 'REFUSED', refusalReason: storeReason(e.reason) });
      for (const s of skippedLines) failed.set(s.recordId, { refusal: 'SKIPPED', refusalReason: storeReason(s.reason) });
      const booked = ordered.map((s) => s.recordId).filter((id) => !failed.has(id));
      // Annotations only: each line's movement is already settled above, so no transaction is needed.
      if (booked.length > 0)
        await this.prisma.importedRecord.updateMany({
          where: { batchId, id: { in: booked } },
          data: { refusal: null, refusalReason: null },
        });
      for (const [id, data] of failed) await this.prisma.importedRecord.updateMany({ where: { batchId, id }, data });
    };

    try {
      for (const [processed, selection] of ordered.entries()) {
        await progress?.(processed);
        try {
          const record = await this.prisma.importedRecord.findFirst({
            where: { id: selection.recordId, batchId },
          });

          const done = (booked: boolean) => {
            if (booked) imported += 1;
            else
              skippedLines.push({
                recordId: selection.recordId,
                reason: reason('IMPORT_REASON_ALREADY_IMPORTED'),
              });
          };
          if (!record) throw new NotFoundException({ messageCode: 'IMPORT_LINE_NOT_FOUND' });
          if (record.isImported) {
            done(false);
            continue;
          }
          if (!record.parsedAmount || !record.parsedDate) {
            throw new BadRequestException({ messageCode: 'IMPORT_LINE_UNREAD' });
          }

          if (selection.linkToTransactionId) {
            done(
              await this.linkRecord(
                householdId,
                batch.accountId,
                target.currency,
                batchId,
                record,
                selection.linkToTransactionId,
                fileRule,
                actorId,
              ),
            );
            continue;
          }

          // Besides its currency (refused below), the only error a line keeps date and value with.
          // A link above books nothing and never uses the description.
          if (!record.parsedDescription) throw new BadRequestException({ messageCode: 'IMPORT_LINE_EMPTY_DESCRIPTION' });

          const amount = record.parsedAmount;
          const isExpense = amount.isNegative();
          const absolute = amount.abs().toString();
          // On a credit card a positive line is a refund or a statement payment, as
          // the person says. Without a choice it is not imported; loading the file
          // again offers it, since only imported lines count as duplicates.
          const isCardCredit = target.type === 'CREDIT_CARD' && !isExpense;
          if (isCardCredit && !selection.cardLine) {
            throw new BadRequestException({ messageCode: 'IMPORT_LINE_KIND_REQUIRED' });
          }
          if (isCardCredit && selection.cardLine === 'PAYMENT') {
            done(
              await importCardPayment(
                { prisma: this.prisma, cards: this.cards, transactions: this.transactions },
                householdId,
                batchId,
                batch.accountId,
                fileRule,
                record,
                selection,
                target.currency,
                batch.createdAt,
                (tx) => this.acceptsLine(tx, householdId, batch.accountId!, batchId, target.currency, fileRule, record),
                actorId,
              ),
            );
            continue;
          }
          // On a benefit card a positive line is a top-up or a refund of a purchase.
          const benefitCredit = isBenefit && !isExpense ? selection.benefitKind : undefined;
          if (isBenefit && !isExpense && !benefitCredit) {
            throw new BadRequestException({ messageCode: 'IMPORT_CREDIT_KIND_REQUIRED' });
          }
          if (benefitCredit === 'REVERSAL' && !selection.reversalOfTransactionId) {
            throw new BadRequestException({ messageCode: 'IMPORT_REFUND_PURCHASE_REQUIRED' });
          }
          if (!benefitCredit && !selection.categoryId) {
            throw new BadRequestException({ messageCode: 'IMPORT_CATEGORY_REQUIRED' });
          }
          const currency = record.parsedCurrency ?? target.currency;

          const claimed = await this.prisma.$transaction(async (tx) => {
            // Importing a statement again, an overlapping export or two previews of one
            // file must not move money twice. The account lock makes concurrent
            // confirmations queue.
            // Lock order of every confirmation, skipping what a line does not need:
            // 1 import queue, 2 movement row, 3 benefit category, 4 card, 5 account row.
            // It follows the order of manual writes, so neither side can deadlock.
            await lockImportQueues(tx, batch.accountId!);

            const reversalOfId = benefitCredit === 'REVERSAL' ? selection.reversalOfTransactionId! : undefined;
            if (reversalOfId) await lockMovement(tx, householdId, reversalOfId);
            const topUpCategoryId = benefitCredit === 'TOP_UP' ? await ensureTopUpCategory(tx, householdId) : undefined;
            if (target.type === 'CREDIT_CARD') {
              const card = await tx.card.findFirst({
                where: { householdId, accountId: batch.accountId! },
                select: { id: true },
              });
              if (card) await this.cards.lockCard(card.id, tx);
            }
            // Manual entry takes none of the locks above: this row makes it wait, or
            // makes this line wait and then see it. Taken before any duplicate is read.
            await lockAccountRow(tx, householdId, batch.accountId!);

            const repeats = !(await this.acceptsLine(tx, householdId, batch.accountId!, batchId, target.currency, fileRule, record));
            // Exact duplicates are silently discarded; similar lines (D9) still require declaration.
            if (repeats && !selection.separateMovement) return false;
            // Claimed only now, once the line is known to book: a line discarded above must
            // not stay marked as imported. The import queue taken first serialises the
            // confirmations of the account, so no other one can claim it meanwhile.
            const claim = await tx.importedRecord.updateMany({
              where: { id: record.id, isImported: false },
              data: { isImported: true },
            });
            if (claim.count !== 1) return false;
            let overridden = repeats;

            let categoryId = topUpCategoryId ?? selection.categoryId!;
            if (reversalOfId) {
              categoryId = (await assertReversible(tx, householdId, batch.accountId!, reversalOfId, absolute, record.parsedDate!, currency))
                .categoryId;
            }

            // Money that paid a card must not leave the bank a second time as an expense.
            if (isExpense && target.type !== 'CREDIT_CARD' && !isBenefit) {
              const paid = await cardPaymentsFrom(tx, householdId, batch.accountId!, record.parsedAmount!, record.parsedDate!);
              if (paid.length > 0) {
                if (!selection.notRecordedMovement) {
                  throw new BadRequestException({ messageCode: 'IMPORT_CARD_PAYMENT_EXPENSE_LIKE_PAYMENT' });
                }
                overridden = true;
              }
            }
            // A movement of this account the line may repeat: booked after the preview
            // (D9), or already there when it was previewed (IMP-010, the same signal the
            // preview flags as «Talvez duplicado»). Same declaration either way.
            const near =
              currency.toUpperCase() === target.currency.toUpperCase()
                ? await recordedNear(tx, householdId, batch.accountId!, record.parsedAmount!, record.parsedDate!, batch.createdAt)
                : null;
            if (near) {
              if (!selection.notRecordedMovement) {
                throw new BadRequestException({
                  messageCode:
                    near === 'SINCE_PREVIEW' ? 'IMPORT_CARD_PAYMENT_RECORDED_SINCE_PREVIEW' : 'IMPORT_MOVEMENT_RECORDED_BEFORE_PREVIEW',
                });
              }
              overridden = true;
            }
            // A refusal further down rolls this back with the rest.
            await auditDeclaration(tx, householdId, batchId, record.id, overridden, selection, actorId);

            if (currency.toUpperCase() !== target.currency.toUpperCase()) {
              throw new BadRequestException({
                messageCode: 'IMPORT_LINE_ACCOUNT_CURRENCY_MISMATCH',
                messageParams: { lineCurrency: currency.toUpperCase(), accountCurrency: target.currency },
              });
            }
            // Same rule as manual entry: money out takes a category of expense, money
            // in (card refunds too) one of income. Benefit credits have their own.
            if (!benefitCredit) {
              const category = await tx.category.findFirst({
                where: { id: categoryId, householdId },
                select: { type: true },
              });
              if (!category) throw new NotFoundException({ messageCode: 'IMPORT_CATEGORY_NOT_FOUND' });
              const expected = isExpense ? 'EXPENSE' : 'INCOME';
              if (category.type !== expected) {
                throw new BadRequestException(
                  isExpense ? { messageCode: 'IMPORT_CATEGORY_EXPENSE_REQUIRED' } : { messageCode: 'IMPORT_CATEGORY_INCOME_REQUIRED' },
                );
              }
            }
            // Charges and refunds on a card account enter the statement of their date.
            const cardStatementId =
              target.type === 'CREDIT_CARD'
                ? await this.cards.statementForAccount(tx, householdId, batch.accountId!, record.parsedDate!)
                : undefined;

            const transactionId = await this.ledger.createTransaction(
              {
                householdId,
                cardStatementId,
                kind: benefitCredit === 'TOP_UP' ? 'BENEFIT_LOAD' : isExpense || benefitCredit === 'REVERSAL' ? 'EXPENSE' : 'INCOME',
                reversalOfId,
                description: record.parsedDescription ?? 'Movimento importado',
                date: record.parsedDate!,
                // Derivado de um original imutável, não introduzido à mão.
                provenance: 'NORMALIZED',
                importedRecordId: record.id,
                // Reprocessar o mesmo registo não duplica.
                idempotencyKey: `import:${record.id}`,
                actorId,
                postings: isExpense
                  ? [
                      {
                        accountId: batch.accountId!,
                        amount: negate(absolute).toString(),
                        currency,
                      },
                      {
                        categoryId,
                        amount: absolute,
                        currency,
                      },
                    ]
                  : [
                      {
                        accountId: batch.accountId!,
                        amount: absolute,
                        currency,
                      },
                      {
                        categoryId,
                        amount: negate(absolute).toString(),
                        currency,
                      },
                    ],
              },
              tx,
            );

            if (cardStatementId) await this.cards.recalculateStatement(cardStatementId, tx);

            // A conciliação fica registada: veio do banco, logo está conciliado.
            await tx.reconciliationMatch.create({
              data: {
                id: newId(),
                transactionId,
                score: 100,
                state: 'MATCHED',
                scoreDetail: {
                  source: 'import',
                  importedRecordId: record.id,
                  reason: reason('IMPORT_REASON_CREATED_FROM_STATEMENT'),
                },
                isConfirmed: true,
                confirmedAt: new Date(),
                confirmedBy: actorId,
              },
            });
            await countLine(tx, householdId, batchId, record.id, actorId);
            return true;
          }, LINE_TRANSACTION);

          done(claimed);
        } catch (error) {
          if (!(error instanceof HttpException)) throw error;
          errors.push({ recordId: selection.recordId, message: refusalMessage(error), reason: reasonOfRefusal(error) });
        }
      }
    } catch (error) {
      await annotate();
      throw error;
    }
    await annotate();

    // The counter and the audit of each line were written with it. Here only the
    // batch closes: not while any line is still refused (from this confirmation or
    // an earlier one), since it can be corrected and retried, and not when nothing
    // was chosen.
    if (selections.length > 0) {
      const stillRefused = await this.prisma.importedRecord.count({
        where: { batchId, refusal: 'REFUSED', isImported: false },
      });
      const closing = closingUpdate(stillRefused);
      // The status and its audit are one change: neither is written without the other (IMP-R14).
      await this.prisma.$transaction(async (tx) => {
        await tx.importBatch.update({ where: { id: batchId }, data: closing.data });
        await tx.auditEvent.create({
          data: {
            id: newId(),
            householdId,
            actorType: actorTypeOf(actorId),
            actorId,
            action: 'import.confirmed',
            entityType: 'ImportBatch',
            entityId: batchId,
            changedFields: closing.changedFields,
          },
        });
      });
    }

    return {
      imported,
      skipped: errors.length + skippedLines.length,
      errors,
      skippedLines,
    };
  }

  /**
   * Whether this line may still be booked: the duplicate rule, read again under the
   * account lock, with the copies of its date or identifier. Counting and auditing the
   * booked line happens in countLine, in the same transaction as the movement.
   */
  private async acceptsLine(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    batchId: string,
    accountCurrency: string,
    fileRule: FileRule,
    record: { id: string; parsedDate: Date | null; externalId: string | null },
    booking = true,
  ): Promise<boolean> {
    // Only the copies of this line's date or identifier can change its verdict.
    const copies = await standingCopies(tx, householdId, accountId, batchId, accountCurrency, [record]);
    const judged = fileRule(copies)(record.id);
    // Linking books nothing, so only booking asks for the declaration of a doubtful line.
    return judged.accepted && !(booking && judged.doubt?.needsDeclaration);
  }

  /**
   * Links an imported record to an existing ledger movement; the rules live in
   * import-linking.ts. The duplicate check runs again under the locks there.
   */
  private linkRecord(
    householdId: string,
    accountId: string,
    accountCurrency: string,
    batchId: string,
    record: {
      id: string;
      parsedAmount: { equals(v: unknown): boolean } | null;
      parsedDate: Date | null;
      parsedCurrency: string | null;
      externalId: string | null;
    },
    transactionId: string,
    fileRule: FileRule,
    actorId?: string,
  ): Promise<boolean> {
    return linkRecord(
      { prisma: this.prisma },
      {
        householdId,
        accountId,
        accountCurrency,
        batchId,
        record,
        transactionId,
        actorId,
      },
      fileRule,
      (tx) => this.acceptsLine(tx, householdId, accountId, batchId, accountCurrency, fileRule, record, false),
    );
  }

  async list(householdId: string, viewer: Viewer, filters: { limit?: number; cursor?: string } = {}) {
    const limit = pageSize(filters.limit);
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    // The cursor only marks a position. It must be a batch of this household: the
    // position of any other batch would show where it sorts among the caller's.
    if (filters.cursor) {
      const owned = await this.prisma.importBatch.findFirst({
        where: { id: filters.cursor, householdId, ...visibleByAccountField(hidden) },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }

    const batches = await this.prisma.importBatch.findMany({
      where: { householdId, ...visibleByAccountField(hidden) },
      include: { account: { select: { name: true } } },
      // `id` makes the order total: tied creation instants neither repeat nor skip.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...cursorTake(limit, filters.cursor),
    });
    const page = toCursorPage(batches, limit);

    const items = page.items.map((batch) => ({
      id: batch.id,
      account: batch.account?.name ?? null,
      format: batch.format,
      adapter: batch.adapter,
      status: batch.status,
      totalRecords: batch.totalRecords,
      duplicateRecords: batch.duplicateRecords,
      importedRecords: batch.importedRecords,
      createdAt: batch.createdAt.toISOString(),
      confirmedAt: batch.confirmedAt?.toISOString() ?? null,
    }));
    return { items, nextCursor: page.nextCursor };
  }
}
