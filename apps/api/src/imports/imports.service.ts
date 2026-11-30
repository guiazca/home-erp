import { CardsService } from '../cards/cards.service';
import { TransactionsService } from '../transactions/transactions.service';
import { suggestCardLine, type CardLineKind } from './card-lines';
import { holdsLineOf, standingLines } from './imported-lines';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { LedgerService } from "../ledger/ledger.service";
import { newId } from "../shared/id";
import { formatIso } from "../shared/dates";
import { negate, toMoneyString } from "../shared/money";
import {
  columnProblem,
  detectDelimiter,
  fingerprint,
  normalizeRows,
  readCsv,
  toRows,
  type ColumnMapping,
  type NormalizedRecord,
} from "./csv-parser";
import { firstMatchingRule } from "../categorization/rule-matcher";
import { checkStatement, locateMillenniumTable, statementCurrency } from "./millennium-bcp";
import { refusedLinesWarnings, skippedLines, type SkippedLine } from "./line-accounting";
import {
  BRAZIL_BANK_LABEL,
  brazilWarnings,
  detectBrazilStatement,
} from "./brazil-banks";
import { STORAGE_PORT, type StoragePort } from "../storage/storage.port";
import { pickLinkCandidate, type LinkCandidate } from "./reconciliation";
import { assertReversible, ensureTopUpCategory } from "../benefit-cards/benefit-cards.service";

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
  message: string;
}

export interface ConfirmResult {
  imported: number;
  /** Selections that booked nothing: always `errors` plus `skippedLines`. */
  skipped: number;
  /** Refused, with what the person can do about it. The batch stays open. */
  errors: ImportLineError[];
  /** Nothing left to do: the line had already been imported. */
  skippedLines: Array<{ recordId: string; reason: string }>;
}

const ALREADY_IMPORTED = "Esta linha já foi importada, por este pedido ou por outro desta importação.";

export type DuplicateVerdict = "EXACT" | "PROBABLE" | "NEW";

export interface PreviewRecord {
  id: string;
  lineNumber: number;
  date: string | null;
  amount: string | null;
  currency: string | null;
  description: string | null;
  externalId: string | null;
  verdict: DuplicateVerdict;
  duplicateReason: string | null;
  duplicateOfId: string | null;
  errors: string[];
  suggestedCategoryId: string | null;
  suggestedCategoryName: string | null;
  /** Existing ledger movement proposed for "link" instead of "create". */
  linkCandidate: LinkCandidate | null;
  /**
   * A bank line that looks like a card payment already recorded: a suggestion to
   * link it to `linkTo` instead of importing the money again.
   */
  recordedCardPayment: { linkTo: string } | null;
  /** Positive lines of a credit card: a person must say what each one is. */
  cardCredit: {
    suggestion: { kind: CardLineKind; reason: string } | null;
    /** A recorded payment this line can be linked to. A suggestion: never applied alone. */
    existingPayment: LinkCandidate | null;
  } | null;
  /** What became of this line: whether it was imported and to what transaction. */
  destination: { imported: boolean; transaction: { id: string; status: string } | null };
}

/** How far apart two records of one payment can be dated. */
const around = (date: Date) => ({
  gte: new Date(date.getTime() - 5 * 86_400_000),
  lte: new Date(date.getTime() + 5 * 86_400_000),
});

/**
 * Quotes never tell two lines apart: the reader used until R2.6 deleted the ones
 * inside an unquoted field, so what is already stored may not have them. They
 * are removed, not turned into a space, from every value that is compared.
 */
const withoutQuotes = (value: string): string => value.replaceAll('"', "");

const comparableText = (value: string | null): string =>
  withoutQuotes(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const MAX_PHYSICAL_LINES = 20_000;

/**
 * PostgreSQL cannot store a NUL and rewrites a lone surrogate, so neither may
 * reach it: refuse the request and say where, instead of failing with a 500.
 */
function assertStorableText(input: { filename: string; content: string; mapping: ColumnMapping; adapter?: string }): void {
  // A NUL (kept apart: lint refuses it in a pattern) or half of a surrogate pair.
  const unstorable = new RegExp(`${String.fromCharCode(0)}|\\p{Surrogate}`, "u");
  const at = input.content.search(unstorable);
  if (at >= 0) {
    const line = input.content.slice(0, at).split(/\r\n|\r|\n/).length;
    throw new BadRequestException(
      `O ficheiro tem um carácter nulo ou inválido na linha ${line}. Grave-o como texto UTF-8 (não UTF-16) e carregue-o de novo.`,
    );
  }
  const fields: unknown[] = [input.filename, input.adapter, ...(Object.values(input.mapping) as unknown[])];
  if (fields.some((value) => typeof value === "string" && unstorable.test(value))) {
    throw new BadRequestException("O nome do ficheiro ou o mapeamento têm caracteres nulos ou inválidos.");
  }
}

/** Splits the file with the separator its own layout asks for, and recognises the bank. */
function readStatement(content: string, mapping: ColumnMapping) {
  // A recognised layout decides the separator; metadata above it cannot mislead.
  const known = [";", ",", "\t", "|"].find((candidate) => {
    const records = readCsv(content, candidate);
    return locateMillenniumTable(records) !== null || detectBrazilStatement(records) !== null;
  });
  const records = readCsv(content, known ?? detectDelimiter(content, [mapping.date, mapping.description]));
  // Bank exports with a metadata block above the table (Millennium BCP).
  const table = locateMillenniumTable(records);
  // Banco do Brasil / Bradesco exports: fixed layout, so their mapping wins.
  const brazil = table ? null : detectBrazilStatement(records);
  return { records, table, brazil };
}

@Injectable()
export class ImportsService {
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
    input: {
      accountId: string;
      filename: string;
      content: string;
      mapping: ColumnMapping;
      adapter?: string;
    },
  ): Promise<{
    batchId: string;
    headers: string[];
    records: PreviewRecord[];
    summary: unknown;
    warnings: string[];
    /** Recognised bank layout, or null for generic/Millennium files. */
    detectedBank: { code: string; label: string } | null;
    /** Physical lines of the file. Each one is a record or one of `skippedLines`. */
    physicalLines: number;
    /** Lines that are not records, with the reason. Only returned here: not persisted. */
    skippedLines: SkippedLine[];
  }> {
    const account = await this.prisma.financialAccount.findFirst({
      where: { id: input.accountId, householdId },
      select: { id: true, currency: true, status: true, type: true },
    });
    if (!account) throw new NotFoundException("Conta não encontrada.");
    if (account.status !== 'ACTIVE') {
      throw new BadRequestException('A conta está arquivada e não aceita importações. Reative-a para continuar.');
    }

    assertStorableText(input);
    // Every line is reported back, so their number is bounded too.
    if (input.content.split(/\r\n|\r|\n/, MAX_PHYSICAL_LINES + 2).length > MAX_PHYSICAL_LINES + 1) {
      throw new BadRequestException(`Ficheiro demasiado grande: máximo de ${MAX_PHYSICAL_LINES} linhas.`);
    }

    const { records, table, brazil } = readStatement(input.content, input.mapping);
    const generic = brazil ? null : toRows(table ? table.records : records);
    const headers = brazil ? brazil.headers : generic!.headers;
    const rows = brazil ? brazil.rows : generic!.rows;
    const mapping = brazil ? brazil.mapping : input.mapping;
    if (generic?.header?.error) {
      throw new BadRequestException(`Cabeçalho ilegível na linha ${generic.header.lineNumber}: ${generic.header.error}`);
    }

    if (rows.length === 0) {
      throw new BadRequestException("O ficheiro não contém linhas de dados.");
    }
    if (rows.length > 5000) {
      throw new BadRequestException(
        "Ficheiro demasiado grande: máximo de 5000 linhas por importação.",
      );
    }

    const problem = columnProblem(headers, mapping);
    if (problem) throw new BadRequestException(problem);
    if (
      !mapping.amount &&
      !mapping.debit &&
      !mapping.credit
    ) {
      throw new BadRequestException(
        "Indique a coluna de montante, ou as colunas de débito e crédito.",
      );
    }

    // A recognised statement states its currency: booking reais as euros would be
    // a silent conversion at 1:1.
    if (brazil && brazil.currency !== account.currency.toUpperCase()) {
      throw new BadRequestException(
        `Extrato em ${brazil.currency}, mas a conta está em ${account.currency}. Escolha uma conta em ${brazil.currency}: moedas diferentes nunca se somam.`,
      );
    }

    const declared = table ? statementCurrency(table) : null;
    if (declared && declared !== account.currency.toUpperCase()) {
      throw new BadRequestException(
        `Extrato em ${declared.slice(0, 20)}, mas a conta está em ${account.currency}. Escolha uma conta na moeda do extrato: moedas diferentes nunca se somam.`,
      );
    }

    const normalized = normalizeRows(
      rows,
      mapping,
      account.id,
      account.currency,
    );

    // Hash do ficheiro: reimportar o mesmo ficheiro é detetável de imediato.
    const fileHash = createHash("sha256").update(input.content).digest("hex");

    // Same file already imported into this account? Warn, never block: the
    // per-record fingerprints still protect against duplicate transactions.
    const previous = await this.prisma.importBatch.findFirst({
      where: {
        householdId,
        accountId: account.id,
        file: { is: { householdId, sha256: fileHash } },
      },
      select: { createdAt: true },
      orderBy: { createdAt: "desc" },
    });

    const batchId = newId();

    // Preserve the original file (ADR-0010). The physical key is generated
    // here, never derived from the uploaded name (invariant I10).
    const original = Buffer.from(input.content, "utf8");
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
            mimeDeclared: "text/csv",
            sizeBytes: original.length,
            sha256: fileHash,
          },
        });
        await tx.importBatch.create({
          data: {
            id: batchId,
            householdId,
            accountId: account.id,
            fileId,
            format: "csv",
            adapter: input.adapter ?? "generic-csv",
            status: "PARSED",
            totalRecords: normalized.length,
            columnMapping: {
              ...mapping,
              filename: input.filename,
              fileHash,
            },
          },
        });

        for (const record of normalized) {
          await tx.importedRecord.create({
            data: {
              id: newId(),
              batchId,
              // A linha original, preservada integralmente. Imutável.
              rawData: record.raw,
              lineNumber: record.lineNumber,
              externalId: record.externalId && withoutQuotes(record.externalId),
              parsedDate: record.date,
              parsedAmount: record.amount
                ? new Prisma.Decimal(record.amount)
                : null,
              parsedCurrency: record.currency,
              parsedDescription: record.description,
              // The stored text keeps its quotes; what is compared does not.
              fingerprint: fingerprint({
                accountId: account.id,
                date: record.date,
                amount: record.amount,
                description: record.description && withoutQuotes(record.description),
              }),
            },
          });
        }
      });
    } catch (error) {
      // Do not leave an orphan blob when the database write fails.
      await this.storage.delete(householdId, storageKey);
      throw error;
    }

    const skipped = skippedLines(
      records,
      brazil ? brazil.headerLineNumber : generic!.header!.lineNumber,
      rows,
      brazil?.notes,
    );

    const preview = await this.buildPreview(
      householdId,
      batchId,
      account.id,
      normalized,
    );

    await this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status: "PREVIEWED",
        duplicateRecords: preview.filter((r) => r.verdict !== "NEW").length,
      },
    });

    return {
      batchId,
      headers,
      detectedBank: brazil
        ? { code: brazil.bank, label: BRAZIL_BANK_LABEL[brazil.bank] }
        : null,
      warnings: [
        ...(previous
          ? [
              `Este ficheiro já foi carregado para esta conta em ${previous.createdAt.toISOString().slice(0, 10)}. Os movimentos repetidos são marcados como duplicados.`,
            ]
          : []),
        ...refusedLinesWarnings(skipped),
        ...(table ? checkStatement(table, account.currency) : []),
        ...(brazil ? brazilWarnings(brazil, account.currency) : []),
      ],
      physicalLines: records.reduce((total, r) => total + r.lines.length, 0),
      skippedLines: skipped,
      records: preview,
      summary: {
        total: preview.length,
        exactDuplicates: preview.filter((r) => r.verdict === "EXACT").length,
        probableDuplicates: preview.filter((r) => r.verdict === "PROBABLE")
          .length,
        withErrors: preview.filter((r) => r.errors.length > 0).length,
        importable: preview.filter(
          (r) => r.verdict === "NEW" && r.errors.length === 0,
        ).length,
      },
    };
  }

  /**
   * Classifica cada registo. Nunca exclui em silêncio: um provável duplicado é
   * mostrado ao lado do registo que se parece com ele, e o humano decide.
   */
  private async buildPreview(
    householdId: string,
    batchId: string,
    accountId: string,
    normalized: NormalizedRecord[],
  ): Promise<PreviewRecord[]> {
    const stored = await this.prisma.importedRecord.findMany({
      where: { batchId },
      orderBy: { lineNumber: "asc" },
    });

    const benefit =
      (await this.prisma.financialAccount.count({ where: { id: accountId, householdId, type: "MEAL_BENEFIT" } })) > 0;
    const card = await this.prisma.card.findFirst({ where: { householdId, accountId }, select: { id: true } });
    const rules = await this.prisma.categorizationRule.findMany({
      where: { householdId, isActive: true },
      include: { category: { select: { id: true, name: true, type: true } } },
      orderBy: { priority: "asc" },
    });

    const results: PreviewRecord[] = [];
    // Duplicados dentro do próprio ficheiro também contam.
    const seenInBatch = new Map<string, string>();

    for (const record of stored) {
      const source = normalized.find((n) => n.lineNumber === record.lineNumber);
      let verdict: DuplicateVerdict = "NEW";
      let reason: string | null = null;
      let duplicateOfId: string | null = null;
      let linkCandidate: LinkCandidate | null = null;

      // 1. Identificador da instituição — quando existe, decide sozinho.
      if (record.externalId) {
        const previous = await this.prisma.importedRecord.findFirst({
          where: {
            externalId: record.externalId,
            batchId: { not: batchId },
            batch: { householdId, accountId },
            ...standingLines,
          },
          select: { id: true },
        });
        if (previous) {
          verdict = "EXACT";
          reason = `Identificador ${record.externalId} já importado.`;
          duplicateOfId = previous.id;
        }
      }

      // 2. Impressão digital de conta + data + valor + descrição.
      if (verdict === "NEW" && record.fingerprint) {
        const previous = await this.prisma.importedRecord.findFirst({
          where: {
            fingerprint: record.fingerprint,
            batchId: { not: batchId },
            batch: { householdId, accountId },
            ...standingLines,
          },
          select: { id: true },
        });
        if (previous) {
          verdict = "EXACT";
          reason =
            "Movimento idêntico já importado (mesma data, valor e descrição).";
          duplicateOfId = previous.id;
        } else {
          const inBatch = seenInBatch.get(record.fingerprint);
          if (inBatch) {
            verdict = "EXACT";
            reason = "Linha repetida dentro do próprio ficheiro.";
            duplicateOfId = inBatch;
          } else {
            seenInBatch.set(record.fingerprint, record.id);
          }
        }
      }

      // Benefit cards: same rule as the confirmation, so a line the server will
      // refuse is never presented (or pre-selected) as new.
      if (verdict === "NEW" && benefit && record.parsedDate && record.parsedAmount) {
        if (await this.alreadyOnAccount(this.prisma, householdId, accountId, record)) {
          verdict = "EXACT";
          reason = "Já existe no cartão um movimento importado igual a esta linha.";
        }
      }

      // 3. Sinal fraco: mesmo valor na mesma conta numa janela de 3 dias.
      //    Só sugere; nunca decide. Dois cafés de 2,50 no mesmo dia são
      //    legítimos e não podem ser apagados por heurística.
      if (verdict === "NEW" && record.parsedAmount && record.parsedDate) {
        const from = new Date(record.parsedDate.getTime() - 3 * 86_400_000);
        const to = new Date(record.parsedDate.getTime() + 3 * 86_400_000);

        const similar = await this.prisma.posting.findMany({
          where: {
            accountId,
            amount: record.parsedAmount,
            transaction: {
              householdId,
              status: { not: "CANCELLED" },
              date: { gte: from, lte: to },
            },
          },
          select: {
            id: true,
            transactionId: true,
            transaction: { select: { date: true } },
          },
        });
        if (similar.length > 0) {
          linkCandidate = pickLinkCandidate(
            record.parsedDate,
            similar.map((p) => ({
              transactionId: p.transactionId,
              date: p.transaction.date,
            })),
          );
          verdict = "PROBABLE";
          reason = "Existe um movimento do mesmo valor nesta conta em ±3 dias.";
        }
      }

      // Sugestão de categoria por regra determinística.
      let suggestedCategoryId: string | null = null;
      let suggestedCategoryName: string | null = null;
      // A rule for a shop's purchases says nothing about money coming back from it.
      const sideType = record.parsedAmount?.isNegative() ? "EXPENSE" : "INCOME";
      const matchedRule = firstMatchingRule(
        rules.filter((r) => r.category.type === sideType),
        record.parsedDescription ?? "",
      );
      if (matchedRule) {
        suggestedCategoryId = matchedRule.category.id;
        suggestedCategoryName = matchedRule.category.name;
      }

      let cardCredit: PreviewRecord["cardCredit"] = null;
      if (card && record.parsedAmount?.greaterThan(0) && record.parsedDate) {
        const recorded = await this.cardPaymentsFrom(this.prisma, householdId, accountId, record.parsedAmount, record.parsedDate);
        const existingPayment = recorded.length > 0 ? pickLinkCandidate(record.parsedDate, recorded) : null;
        cardCredit = {
          suggestion: suggestCardLine(record.parsedDescription, existingPayment !== null),
          existingPayment,
        };
      }

      let recordedCardPayment: PreviewRecord["recordedCardPayment"] = null;
      if (!card && !benefit && record.parsedAmount?.isNegative() && record.parsedDate) {
        const found = await this.cardPaymentsFrom(this.prisma, householdId, accountId, record.parsedAmount, record.parsedDate);
        if (found.length > 0) {
          recordedCardPayment = { linkTo: pickLinkCandidate(record.parsedDate, found)!.transactionId };
        }
      }

      results.push({
        recordedCardPayment,
        cardCredit,
        id: record.id,
        lineNumber: record.lineNumber,
        date: record.parsedDate ? formatIso(record.parsedDate) : null,
        amount: record.parsedAmount
          ? toMoneyString(record.parsedAmount.toString())
          : null,
        currency: record.parsedCurrency,
        description: record.parsedDescription,
        externalId: record.externalId,
        verdict,
        duplicateReason: reason,
        duplicateOfId,
        errors: source?.errors ?? [],
        suggestedCategoryId,
        suggestedCategoryName,
        linkCandidate,
        destination: { imported: record.isImported, transaction: null },
      });
    }

    return results;
  }

  async getPreview(householdId: string, batchId: string) {
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId },
      include: {
        account: { select: { id: true, name: true, currency: true } },
      },
    });
    if (!batch) throw new NotFoundException("Importação não encontrada.");
    if (!batch.accountId)
      throw new BadRequestException("Importação sem conta associada.");

    const records = await this.prisma.importedRecord.findMany({
      where: { batchId },
      orderBy: { lineNumber: "asc" },
    });

    const normalized: NormalizedRecord[] = records.map((r) => ({
      lineNumber: r.lineNumber,
      raw: r.rawData as Record<string, string>,
      date: r.parsedDate,
      amount: r.parsedAmount?.toString() ?? null,
      currency: r.parsedCurrency,
      description: r.parsedDescription,
      externalId: r.externalId,
      fingerprint: r.fingerprint ?? "",
      errors: [],
    }));

    const preview = await this.buildPreview(
      householdId,
      batchId,
      batch.accountId,
      normalized,
    );
    const destinations = await this.destinations(householdId, records);

    return {
      batchId,
      account: batch.account,
      status: batch.status,
      records: preview.map((r) => ({ ...r, destination: destinations.get(r.id)! })),
    };
  }

  /**
   * What became of each line (TRC-008): whether it was imported and the movement
   * it stands for. A link prevails: reconciling moves lines to a new movement.
   * Why a line was not imported is not stored.
   */
  private async destinations(householdId: string, records: Array<{ id: string; isImported: boolean }>) {
    const ids = records.map((r) => r.id);
    const [own, linked] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { householdId, importedRecordId: { in: ids } },
        select: { id: true, status: true, importedRecordId: true },
      }),
      this.prisma.importedRecordLink.findMany({
        where: { householdId, importedRecordId: { in: ids }, transaction: { householdId } },
        select: { importedRecordId: true, transaction: { select: { id: true, status: true } } },
      }),
    ]);
    const movements = new Map(own.map((t) => [t.importedRecordId!, { id: t.id, status: t.status }]));
    for (const l of linked) movements.set(l.importedRecordId, { id: l.transaction.id, status: l.transaction.status });
    return new Map(records.map((r) => [r.id, { imported: r.isImported, transaction: movements.get(r.id) ?? null }]));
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
  ): Promise<ConfirmResult> {
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId },
      select: { id: true, accountId: true, status: true },
    });
    if (!batch) throw new NotFoundException("Importação não encontrada.");
    if (!batch.accountId)
      throw new BadRequestException("Importação sem conta associada.");
    // A conta pode ter sido arquivada depois da pré-visualização: recusa antes
    // de importar o que quer que seja, em vez de falhar a meio do lote.
    const target = await this.prisma.financialAccount.findFirst({
      where: { id: batch.accountId, householdId },
      select: { status: true, type: true, currency: true },
    });
    if (!target) throw new NotFoundException("Conta não encontrada.");
    const isBenefit = target.type === "MEAL_BENEFIT";
    if (target.status !== "ACTIVE") {
      throw new BadRequestException(
        "A conta está arquivada e não aceita importações. Reative-a para continuar.",
      );
    }
    if (batch.status === "CONFIRMED") {
      throw new BadRequestException("Esta importação já foi confirmada.");
    }

    let imported = 0;
    let skipped = 0;
    // Each line is atomic on its own: a refused line is reported and the others go on.
    const errors: ImportLineError[] = [];
    const skippedLines: ConfirmResult["skippedLines"] = [];

    for (const selection of selections) {
      try {
      const record = await this.prisma.importedRecord.findFirst({
        where: { id: selection.recordId, batchId },
      });

      if (
        !record ||
        record.isImported ||
        !record.parsedAmount ||
        !record.parsedDate
      ) {
        if (record?.isImported) {
          skippedLines.push({ recordId: selection.recordId, reason: ALREADY_IMPORTED });
        }
        skipped += 1;
        continue;
      }

      if (selection.linkToTransactionId) {
        const linked = await this.linkRecord(
          householdId,
          batch.accountId,
          record,
          selection.linkToTransactionId,
          actorId,
        );
        if (linked) imported += 1;
        else skipped += 1;
        continue;
      }

      const amount = record.parsedAmount;
      const isExpense = amount.isNegative();
      const absolute = amount.abs().toString();
      // On a credit card a positive line is a refund or a statement payment, as
      // the person says. Without a choice it is ignored; loading the file again
      // offers it, since only imported lines count as duplicates.
      const isCardCredit = target.type === "CREDIT_CARD" && !isExpense;
      if (isCardCredit && !selection.cardLine) {
        skipped += 1;
        continue;
      }
      if (isCardCredit && selection.cardLine === "PAYMENT") {
        const created = await this.importCardPayment(householdId, batchId, batch.accountId, record, selection, target.currency, actorId);
        if (created) imported += 1;
        else skipped += 1;
        continue;
      }
      // On a benefit card a positive line is a top-up or a refund of a purchase.
      const benefitCredit = isBenefit && !isExpense ? selection.benefitKind : undefined;
      if (
        (isBenefit && !isExpense && !benefitCredit) ||
        (benefitCredit === "REVERSAL" && !selection.reversalOfTransactionId) ||
        (!benefitCredit && !selection.categoryId)
      ) {
        skipped += 1;
        continue;
      }
      const currency = record.parsedCurrency ?? target.currency;

      const claimed = await this.prisma.$transaction(async (tx) => {
        // Importing a statement again, an overlapping export or two previews of one
        // file must not move money twice. The account lock makes concurrent
        // confirmations queue.
        {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import:${batch.accountId!}`}))`;
          if (await this.alreadyOnAccount(tx, householdId, batch.accountId!, record)) {
            if (!selection.separateMovement) return false;
            await tx.auditEvent.create({
              data: {
                id: newId(),
                householdId,
                actorType: "HUMAN",
                actorId,
                action: "import.duplicate_overridden",
                entityType: "ImportBatch",
                entityId: batchId,
                reason: `importedRecord=${record.id}`,
              },
            });
          }
        }

        // Reivindica o registo de forma atómica: numa confirmação simultânea só
        // uma transação passa daqui; a outra salta o registo em vez de duplicar
        // ou rebentar na chave de idempotência.
        const claim = await tx.importedRecord.updateMany({
          where: { id: record.id, isImported: false },
          data: { isImported: true },
        });
        if (claim.count !== 1) return false;

        let categoryId = selection.categoryId!;
        let reversalOfId: string | undefined;
        if (benefitCredit === "TOP_UP") {
          categoryId = await ensureTopUpCategory(tx, householdId);
        } else if (benefitCredit === "REVERSAL") {
          reversalOfId = selection.reversalOfTransactionId!;
          categoryId = (
            await assertReversible(tx, householdId, batch.accountId!, reversalOfId, absolute, record.parsedDate!, currency)
          ).categoryId;
        }

        // Money that paid a card must not leave the bank a second time as an expense.
        if (isExpense && target.type !== "CREDIT_CARD" && !isBenefit && !selection.separateMovement) {
          const paid = await this.cardPaymentsFrom(tx, householdId, batch.accountId!, record.parsedAmount!, record.parsedDate!);
          if (paid.length > 0) {
            throw new BadRequestException(
              "Possível duplicado: esta saída parece um pagamento de cartão já registado. Ligue a linha a esse pagamento; se é outro movimento, assinale-o.",
            );
          }
        }

        if (currency.toUpperCase() !== target.currency.toUpperCase()) {
          throw new BadRequestException(`A linha está em ${currency.toUpperCase()} e a conta em ${target.currency}.`);
        }
        // Same rule as manual entry: money out takes a category of expense, money
        // in (card refunds too) one of income. Benefit credits have their own.
        if (!benefitCredit) {
          const category = await tx.category.findFirst({ where: { id: categoryId, householdId }, select: { type: true } });
          if (!category) throw new NotFoundException("Categoria não encontrada.");
          const expected = isExpense ? "EXPENSE" : "INCOME";
          if (category.type !== expected) {
            throw new BadRequestException(
              isExpense ? "Uma saída precisa de uma categoria de despesa." : "Uma entrada ou devolução precisa de uma categoria de receita.",
            );
          }
        }
        // Charges and refunds on a card account enter the statement of their date.
        const cardStatementId =
          target.type === "CREDIT_CARD"
            ? await this.cards.statementForAccount(tx, householdId, batch.accountId!, record.parsedDate!)
            : undefined;

        const transactionId = await this.ledger.createTransaction(
          {
            householdId,
            cardStatementId,
            kind:
              benefitCredit === "TOP_UP"
                ? "BENEFIT_LOAD"
                : isExpense || benefitCredit === "REVERSAL"
                  ? "EXPENSE"
                  : "INCOME",
            reversalOfId,
            description: record.parsedDescription ?? "Movimento importado",
            date: record.parsedDate!,
            // Derivado de um original imutável, não introduzido à mão.
            provenance: "NORMALIZED",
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
            state: "MATCHED",
            scoreDetail: {
              source: "import",
              importedRecordId: record.id,
              reason: "Criado diretamente a partir do extrato bancário.",
            },
            isConfirmed: true,
            confirmedAt: new Date(),
            confirmedBy: actorId,
          },
        });
        return true;
      });

      if (claimed) imported += 1;
      else skipped += 1;
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        skipped += 1;
        errors.push({ recordId: selection.recordId, message: error.message });
      }
    }

    // With refused lines the batch stays open, so they can be corrected and retried.
    await this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status: errors.length > 0 ? "PREVIEWED" : "CONFIRMED",
        importedRecords: await this.prisma.importedRecord.count({ where: { batchId, isImported: true } }),
        confirmedAt: new Date(),
      },
    });

    await this.prisma.auditEvent.create({
      data: {
        id: newId(),
        householdId,
        actorType: "HUMAN",
        actorId,
        action: "import.confirmed",
        entityType: "ImportBatch",
        entityId: batchId,
        changedFields: ["status", "importedRecords"],
      },
    });

    return { imported, skipped, errors, skippedLines };
  }

  /**
   * Card payments of this amount on an account (the bank's or the card's side)
   * around this date, that no line of this account's statements stands for yet:
   * the line can be linked to one of them (D16).
   */
  private async cardPaymentsFrom(
    client: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    amount: Prisma.Decimal,
    date: Date,
  ) {
    const rows = await client.posting.findMany({
      where: {
        accountId,
        amount,
        transaction: {
          householdId,
          kind: "CARD_PAYMENT",
          status: { not: "CANCELLED" },
          date: around(date),
          NOT: holdsLineOf(accountId),
        },
      },
      select: { transactionId: true, transaction: { select: { date: true } } },
    });
    return rows.map((p) => ({ transactionId: p.transactionId, date: p.transaction.date }));
  }

  /**
   * A card line the person identified as the payment of a statement. It creates
   * the payment from the bank account and statement they chose, with the same
   * limit as any payment. Never income, never an expense.
   */
  private async importCardPayment(
    householdId: string,
    batchId: string,
    accountId: string,
    record: { id: string; parsedAmount: Prisma.Decimal | null; parsedDate: Date | null; parsedCurrency: string | null },
    selection: { paymentFromAccountId?: string; statementId?: string; separateMovement?: boolean; allowExcess?: boolean },
    currency: string,
    actorId?: string,
  ): Promise<boolean> {
    if (!selection.paymentFromAccountId || (!selection.statementId && !selection.allowExcess)) {
      throw new BadRequestException("Escolha a conta de onde saiu o pagamento e a fatura paga.");
    }
    if (record.parsedCurrency && record.parsedCurrency.toUpperCase() !== currency.toUpperCase()) {
      throw new BadRequestException("A moeda da linha não é a do cartão.");
    }
    const card = await this.prisma.card.findFirst({ where: { householdId, accountId }, select: { id: true } });
    if (!card) throw new BadRequestException("Esta conta de cartão não tem um cartão com faturas.");

    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.importedRecord.updateMany({ where: { id: record.id, isImported: false }, data: { isImported: true } });
      if (claim.count !== 1) return false;
      // Under the card lock: a payment recorded meanwhile is seen here.
      await this.cards.lockCard(card.id, tx);
      const existing = await this.cardPaymentsFrom(tx, householdId, accountId, record.parsedAmount!, record.parsedDate!);
      if (existing.length > 0) {
        if (!selection.separateMovement) {
          throw new BadRequestException(
            "Possível duplicado: já está registado um pagamento com este valor em datas próximas. Ligue a linha a esse pagamento; se é outro movimento, assinale-o.",
          );
        }
        await tx.auditEvent.create({
          data: {
            id: newId(), householdId, actorType: "HUMAN", actorId,
            action: "import.duplicate_overridden", entityType: "ImportBatch", entityId: batchId,
            reason: `importedRecord=${record.id}`,
          },
        });
      }
      // The same money may already be in the ledger as an expense of the bank
      // account (its statement imported first): paying again would take it twice.
      const asExpense = await tx.posting.count({
        where: {
          accountId: selection.paymentFromAccountId!,
          amount: record.parsedAmount!.negated(),
          transaction: { householdId, kind: "EXPENSE", status: { not: "CANCELLED" }, date: around(record.parsedDate!) },
        },
      });
      if (asExpense > 0 && !selection.separateMovement) {
        throw new BadRequestException(
          "Possível duplicado: já existe uma despesa com este valor, em datas próximas, na conta de origem. Se é este pagamento, anule essa despesa em Transações e confirme de novo; se é outro movimento, assinale-o.",
        );
      }
      const payment = await this.transactions.payCardStatementInTx(
        tx,
        householdId,
        {
          cardId: card.id,
          fromAccountId: selection.paymentFromAccountId!,
          amount: record.parsedAmount!.toString(),
          date: record.parsedDate!,
          statementId: selection.statementId,
          allowExcess: selection.allowExcess,
        },
        actorId,
        { provenance: "NORMALIZED", importedRecordId: record.id, idempotencyKey: `import:${record.id}` },
      );
      await tx.reconciliationMatch.create({
        data: {
          id: newId(),
          transactionId: payment.id,
          score: 100,
          state: "MATCHED",
          scoreDetail: { source: "import", importedRecordId: record.id, reason: "Pagamento de fatura confirmado na importação." },
          isConfirmed: true,
          confirmedAt: new Date(),
          confirmedBy: actorId,
        },
      });
      return true;
    });
  }

  /**
   * The account never holds more copies of one line than a single file showed.
   * Lines are compared by parsed date, amount and normalised text, so another
   * amount format is still the same line. The k-th equal line of this file is
   * new only while fewer than k copies are active: a second equal coffee in a
   * longer export is accepted, the same file again is not. Cancelled movements
   * do not count. A bank identifier is unique by itself; when it is new, only
   * copies imported without any identifier can be the same line.
   */
  private async alreadyOnAccount(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    record: {
      batchId: string;
      lineNumber: number;
      externalId: string | null;
      parsedDate: Date | null;
      parsedAmount: Prisma.Decimal | null;
      parsedDescription: string | null;
    },
  ): Promise<boolean> {
    const active = { ...standingLines, batch: { householdId, accountId } };
    if (record.externalId && (await tx.importedRecord.count({ where: { ...active, externalId: record.externalId } })) > 0) {
      return true;
    }
    if (!record.parsedDate || !record.parsedAmount) return false;
    const sameValues = { parsedDate: record.parsedDate, parsedAmount: record.parsedAmount };
    const sameText = (rows: Array<{ parsedDescription: string | null }>) =>
      rows.filter((r) => comparableText(r.parsedDescription) === comparableText(record.parsedDescription)).length;

    const position = sameText(
      await tx.importedRecord.findMany({
        where: { batchId: record.batchId, lineNumber: { lte: record.lineNumber }, ...sameValues },
        select: { parsedDescription: true },
      }),
    );
    const copies = sameText(
      await tx.importedRecord.findMany({
        where: { ...active, ...sameValues, ...(record.externalId ? { externalId: null } : {}) },
        select: { parsedDescription: true },
      }),
    );
    return copies >= position;
  }

  /**
   * Links an imported record to an EXISTING ledger transaction instead of
   * creating a new one. The transaction's values are never changed: only the
   * link and a confirmed reconciliation match are written. Returns false
   * (nothing written) when the target is not an equivalent movement of this
   * household and account still without a line of this account.
   */
  private async linkRecord(
    householdId: string,
    accountId: string,
    record: {
      id: string;
      parsedAmount: { equals(v: unknown): boolean } | null;
    },
    transactionId: string,
    actorId?: string,
  ): Promise<boolean> {
    const posting = await this.prisma.posting.findFirst({
      where: {
        accountId,
        amount: record.parsedAmount as never,
        transactionId,
        // One line of each account per movement.
        transaction: { householdId, status: { not: "CANCELLED" }, NOT: holdsLineOf(accountId) },
      },
      select: { id: true },
    });
    if (!posting) return false;

    // Checked again inside, under the row lock cancelling takes: two lines can
    // never claim one movement, nor one line be used twice.
    const lost = new Error("link lost the race");
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
        const claim = await tx.importedRecord.updateMany({ where: { id: record.id, isImported: false }, data: { isImported: true } });
        const movement = await tx.transaction.findFirst({
          where: { id: transactionId, householdId, status: { not: "CANCELLED" }, NOT: holdsLineOf(accountId) },
          select: { importedRecordId: true },
        });
        if (claim.count !== 1 || !movement) throw lost;
        if (movement.importedRecordId === null) {
          await tx.transaction.update({ where: { id: transactionId }, data: { importedRecordId: record.id } });
        } else {
          // The other side already holds the movement: this line joins it (D16).
          await tx.importedRecordLink.create({
            data: { id: newId(), householdId, importedRecordId: record.id, transactionId },
          });
        }
        await tx.reconciliationMatch.create({
          data: {
            id: newId(),
            transactionId,
            score: 100,
            state: "MATCHED",
            scoreDetail: {
              source: "import-link",
              importedRecordId: record.id,
              reason: "Ligado manualmente a um lançamento existente.",
            },
            isConfirmed: true,
            confirmedAt: new Date(),
            confirmedBy: actorId,
          },
        });
      });
    } catch (error) {
      if (error === lost) return false;
      throw error;
    }
    return true;
  }

  async list(householdId: string) {
    const batches = await this.prisma.importBatch.findMany({
      where: { householdId },
      include: { account: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    return batches.map((batch) => ({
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
  }
}
