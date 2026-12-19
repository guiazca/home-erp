import { assertAccountIdsVisible, hiddenAccountIds, visibleByAccountField, type Viewer } from '../visibility/holder-visibility';
import { CardsService } from "../cards/cards.service";
import { TransactionsService } from "../transactions/transactions.service";
import { suggestCardLine, type CardLineKind } from "./card-lines";
import { holdsLineOf, standingLines } from "./imported-lines";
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
import { cursorTake, pageSize, toCursorPage } from "../shared/cursor-page";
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
import {
  checkStatement,
  locateMillenniumTable,
  statementCurrency,
} from "./millennium-bcp";
import {
  refusedLinesWarnings,
  skippedLines,
  type SkippedLine,
} from "./line-accounting";
import {
  BRAZIL_BANK_LABEL,
  brazilWarnings,
  detectBrazilStatement,
} from "./brazil-banks";
import { STORAGE_PORT, type StoragePort } from "../storage/storage.port";
import {
  assignLinkCandidates,
  type LedgerCandidate,
  type LinkCandidate,
} from "./reconciliation";
import {
  duplicateRule,
  fileDuplicateRule,
  type FileLine,
  type StandingCopy,
} from "./duplicate-rule";
import {
  assertReversible,
  ensureTopUpCategory,
} from "../benefit-cards/benefit-cards.service";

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

const ALREADY_IMPORTED =
  "Esta linha já foi importada, por este pedido ou por outro desta importação.";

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
  linkCandidate: PreviewLinkCandidate | null;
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
}

/** A suggested link, with the manual movement it points to, so the person can compare. */
export interface PreviewLinkCandidate extends LinkCandidate {
  movement: { date: string; description: string; amount: string; currency: string };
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

/** An imported record as the duplicate rule reads it. */
const ruleContent = (
  r: {
    id: string;
    parsedDate: Date | null;
    parsedAmount: { toString(): string } | null;
    parsedCurrency?: string | null;
    parsedDescription: string | null;
    externalId: string | null;
  },
  accountCurrency: string,
) => ({
  id: r.id,
  date: r.parsedDate ?? null,
  amount: r.parsedAmount?.toString() ?? null,
  currency: r.parsedCurrency ?? accountCurrency,
  description: r.parsedDescription ?? null,
  externalId: r.externalId ?? null,
});

const MAX_PHYSICAL_LINES = 20_000;

/**
 * How a refusal opens says which declaration answers it; the web reads these
 * words. An imported line: `separateMovement`. A recorded payment or expense:
 * `notRecordedMovement`. Neither one overrides the other's checks.
 */
const IMPORTED_LINE = "Possível duplicado de linha importada:";
const RECORDED_MOVEMENT = "Possível duplicado de movimento registado:";

const RECORDED_SINCE_PREVIEW = `${RECORDED_MOVEMENT} depois desta pré-visualização foi registado nesta conta um movimento com este valor em datas próximas. Se é o mesmo, não importe a linha; se é outro movimento, assinale-o.`;
const RECORDED_BEFORE_PREVIEW = `${RECORDED_MOVEMENT} nesta conta há um movimento com este valor em datas próximas. Se é o mesmo, não importe a linha; se é outro movimento, assinale-o.`;

type FileRule = ReturnType<typeof fileDuplicateRule>;

const UNLINKABLE =
  "Não é possível ligar a linha a esse movimento: não corresponde a esta conta e valor, foi anulado ou já tem uma linha deste extrato.";

export type StatementEncoding = "utf-8" | "windows-1252";

const UTF16_REFUSED =
  "O ficheiro parece estar em UTF-16. Grave-o como texto UTF-8 (ou Windows-1252) e carregue-o de novo.";

/**
 * The original bytes of a statement and the text read from them (IMP-021). A client
 * that sends bytes says how it read them, and the text must be exactly what those
 * bytes decode to. Without bytes, the text is stored as UTF-8, as before.
 */
function statementBytes(input: {
  content?: string;
  contentBase64?: string;
  encoding?: StatementEncoding;
}): { bytes: Buffer; content: string; encoding: StatementEncoding | null } {
  if (input.contentBase64 === undefined) {
    if (input.content === undefined)
      throw new BadRequestException("Envie o conteúdo do ficheiro.");
    return { bytes: Buffer.from(input.content, "utf8"), content: input.content, encoding: null };
  }
  if (!input.encoding)
    throw new BadRequestException("Indique a codificação em que o ficheiro foi lido.");
  const bytes = Buffer.from(input.contentBase64, "base64");
  const first = bytes[0];
  const second = bytes[1];
  if ((first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff))
    throw new BadRequestException(UTF16_REFUSED);
  let content: string;
  try {
    content = new TextDecoder(input.encoding, { fatal: input.encoding === "utf-8" }).decode(bytes);
  } catch {
    throw new BadRequestException(
      "O ficheiro não é UTF-8 válido. Grave-o como UTF-8 e carregue-o de novo.",
    );
  }
  if (input.content !== undefined && input.content !== content)
    throw new BadRequestException("O texto enviado não corresponde ao ficheiro original.");
  return { bytes, content, encoding: input.encoding };
}

/** Refuses a line whose occurrence the account already holds, and says what to do. */
/**
 * PostgreSQL cannot store a NUL and rewrites a lone surrogate, so neither may
 * reach it: refuse the request and say where, instead of failing with a 500.
 */
function assertStorableText(input: {
  filename: string;
  content: string;
  mapping: ColumnMapping;
  adapter?: string;
}): void {
  // A NUL (kept apart: lint refuses it in a pattern) or half of a surrogate pair.
  const unstorable = new RegExp(
    `${String.fromCharCode(0)}|\\p{Surrogate}`,
    "u",
  );
  const at = input.content.search(unstorable);
  if (at >= 0) {
    const line = input.content.slice(0, at).split(/\r\n|\r|\n/).length;
    throw new BadRequestException(
      `O ficheiro tem um carácter nulo ou inválido na linha ${line}. Grave-o como texto UTF-8 (não UTF-16) e carregue-o de novo.`,
    );
  }
  // U+FFFD is the Unicode replacement character, indicating encoding issues.
  // This typically occurs when a file is in a non-UTF-8 encoding (e.g., Windows-1252, Latin-1)
  // but is interpreted as UTF-8.
  const replacementChar = '�';
  if (input.content.includes(replacementChar)) {
    const line = input.content.slice(0, input.content.indexOf(replacementChar)).split(/\r\n|\r|\n/).length;
    throw new BadRequestException(
      `O ficheiro tem caracteres corrompidos (codificação) na linha ${line}. Grave-o como texto UTF-8 (não Windows-1252 nem UTF-16) e carregue-o de novo.`,
    );
  }
  const fields: unknown[] = [
    input.filename,
    input.adapter,
    ...(Object.values(input.mapping) as unknown[]),
  ];
  if (
    fields.some((value) => typeof value === "string" && unstorable.test(value))
  ) {
    throw new BadRequestException(
      "O nome do ficheiro ou o mapeamento têm caracteres nulos ou inválidos.",
    );
  }
}

const UNREAD_LINE =
  "A linha não foi lida do ficheiro e não pode ser importada.";
const EMPTY_DESCRIPTION = "Descrição vazia.";

/** What was read again, completed with what the stored values alone prove. */
function storedLineErrors(
  line: NormalizedRecord,
  accountCurrency: string,
  reread: string[],
): string[] {
  const errors = [...reread];
  if (!line.description && !errors.includes(EMPTY_DESCRIPTION))
    errors.push(EMPTY_DESCRIPTION);
  if (
    errors.length === 0 &&
    line.currency &&
    line.currency.toUpperCase() !== accountCurrency.toUpperCase()
  ) {
    errors.push(
      `Linha em ${line.currency}, mas a conta está em ${accountCurrency}: moedas diferentes nunca se somam.`,
    );
  }
  if (errors.length === 0 && (!line.date || line.amount === null))
    errors.push(UNREAD_LINE);
  return errors;
}

/** Splits the file with the separator its own layout asks for, and recognises the bank. */
function readStatement(content: string, mapping: ColumnMapping) {
  // A recognised layout decides the separator; metadata above it cannot mislead.
  const known = [";", ",", "\t", "|"].find((candidate) => {
    const records = readCsv(content, candidate);
    return (
      locateMillenniumTable(records) !== null ||
      detectBrazilStatement(records) !== null
    );
  });
  const records = readCsv(
    content,
    known ?? detectDelimiter(content, [mapping.date, mapping.description]),
  );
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
    warnings: string[];
    /** Recognised bank layout, or null for generic/Millennium files. */
    detectedBank: { code: string; label: string } | null;
    /** Physical lines of the file. Each one is a record or one of `skippedLines`. */
    physicalLines: number;
    /** Lines that are not records, with the reason. Only returned here: not persisted. */
    skippedLines: SkippedLine[];
  }> {
    // The bytes are the original file (IMP-021); the text is what they decode to.
    const statement = statementBytes(raw);
    const input = { ...raw, content: statement.content };
    const account = await this.prisma.financialAccount.findFirst({
      where: { id: input.accountId, householdId },
      select: { id: true, currency: true, status: true, type: true },
    });
    if (!account) throw new NotFoundException("Conta não encontrada.");
    if (account.status !== "ACTIVE") {
      throw new BadRequestException(
        "A conta está arquivada e não aceita importações. Reative-a para continuar.",
      );
    }

    assertStorableText(input);
    // Every line is reported back, so their number is bounded too.
    if (
      input.content.split(/\r\n|\r|\n/, MAX_PHYSICAL_LINES + 2).length >
      MAX_PHYSICAL_LINES + 1
    ) {
      throw new BadRequestException(
        `Ficheiro demasiado grande: máximo de ${MAX_PHYSICAL_LINES} linhas.`,
      );
    }

    const { records, table, brazil } = readStatement(
      input.content,
      input.mapping,
    );
    const generic = brazil ? null : toRows(table ? table.records : records);
    const headers = brazil ? brazil.headers : generic!.headers;
    const rows = brazil ? brazil.rows : generic!.rows;
    const mapping = brazil ? brazil.mapping : input.mapping;
    if (generic?.header?.error) {
      throw new BadRequestException(
        `Cabeçalho ilegível na linha ${generic.header.lineNumber}: ${generic.header.error}`,
      );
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
    if (!mapping.amount && !mapping.debit && !mapping.credit) {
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
    // Millennium statements MUST have explicit currency metadata to prevent silent 1:1 conversions (IMP-015)
    if (table && !declared) {
      throw new BadRequestException(
        `Extrato Millennium sem identificação de moeda. Verifique se o ficheiro está completo ou indique a moeda manualmente.`,
      );
    }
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
    const fileHash = createHash("sha256").update(statement.bytes).digest("hex");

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
            mimeDeclared: "text/csv",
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
                description:
                  record.description && withoutQuotes(record.description),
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

    const account = await this.prisma.financialAccount.findFirst({
      where: { id: accountId, householdId },
      select: { type: true, currency: true },
    });
    const benefit = account?.type === "MEAL_BENEFIT";
    const accountCurrency = account?.currency ?? "";
    const card = await this.prisma.card.findFirst({
      where: { householdId, accountId },
      select: { id: true },
    });
    const file: FileLine[] = stored.map((r) => ({
      ...ruleContent(r, accountCurrency),
      lineNumber: r.lineNumber,
    }));
    const judge = duplicateRule(
      file,
      await this.standingCopies(
        this.prisma,
        householdId,
        accountId,
        batchId,
        accountCurrency,
        stored,
      ),
    );
    const rules = await this.prisma.categorizationRule.findMany({
      where: { householdId, isActive: true },
      include: { category: { select: { id: true, name: true, type: true } } },
      orderBy: { priority: "asc" },
    });

    const results: PreviewRecord[] = [];
    // Candidates are shared out after every line was read: one movement, one line.
    type Wanted = Parameters<typeof assignLinkCandidates>[0];
    const links: Wanted = [];
    const cardSide: Wanted = [];
    const bankSide: Wanted = [];

    for (const record of stored) {
      const source = normalized.find((n) => n.lineNumber === record.lineNumber);
      const judgement = judge(record.id);
      let verdict: DuplicateVerdict = "NEW";
      let reason: string | null = judgement.identifierWarning;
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

      // 1. A mesma regra da confirmação: contagem de linhas iguais e identificador.
      if (judgement.duplicate) {
        verdict = "EXACT";
        reason = judgement.duplicate.reason;
        duplicateOfId = judgement.duplicate.of;
      } else if (judgement.doubt) {
        verdict = "PROBABLE";
        reason = judgement.doubt.reason;
        duplicateOfId = judgement.doubt.of;
      }

      // 3. Sinal fraco: mesmo valor na mesma conta numa janela de 3 dias.
      //    Só sugere; nunca decide. Dois cafés de 2,50 no mesmo dia são
      //    legítimos e não podem ser apagados por heurística.
      if (verdict !== "EXACT" && record.parsedAmount && record.parsedDate) {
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
            currency: true,
            transaction: { select: { date: true } },
          },
        });
        if (similar.length > 0) {
          // Only a movement in the line's own currency can be linked (TRC-019): the
          // confirmation refuses any other, so it must not be offered here either.
          const lineCurrency = (
            record.parsedCurrency ?? accountCurrency
          ).toUpperCase();
          const sameMoney =
            lineCurrency === accountCurrency.toUpperCase()
              ? similar.filter((p) => p.currency.toUpperCase() === lineCurrency)
              : [];
          // A movement that already holds a line of this account cannot take another.
          const free = sameMoney.length
            ? await this.prisma.transaction.findMany({
                where: {
                  householdId,
                  id: { in: sameMoney.map((p) => p.transactionId) },
                  NOT: holdsLineOf(accountId),
                },
                select: { id: true, date: true },
              })
            : [];
          wanted(
            links,
            free.map((t) => ({ transactionId: t.id, date: t.date })),
          );
          if (verdict === "NEW") {
            verdict = "PROBABLE";
            reason =
              "Existe um movimento do mesmo valor nesta conta em ±3 dias.";
          }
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
        const recorded = await this.cardPaymentsFrom(
          this.prisma,
          householdId,
          accountId,
          record.parsedAmount,
          record.parsedDate,
        );
        // A line already imported is offered nothing; the rest is filled in below.
        if (verdict !== "EXACT") wanted(cardSide, recorded);
        cardCredit = { suggestion: null, existingPayment: null };
      }

      if (
        verdict !== "EXACT" &&
        !card &&
        !benefit &&
        record.parsedAmount?.isNegative() &&
        record.parsedDate
      ) {
        wanted(
          bankSide,
          await this.cardPaymentsFrom(
            this.prisma,
            householdId,
            accountId,
            record.parsedAmount,
            record.parsedDate,
          ),
        );
      }

      results.push({
        recordedCardPayment: null,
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
        linkCandidate: null,
      });
    }

    // A card payment is first offered as such; the generic link takes what is left of it.
    const existingPayments = assignLinkCandidates(cardSide);
    const recordedPayments = assignLinkCandidates(bankSide, 5);
    const claimedBy = new Map<string, string>();
    for (const [recordId, c] of [...existingPayments, ...recordedPayments])
      claimedBy.set(c.transactionId, recordId);
    const linkCandidates = assignLinkCandidates(
      links.map((l) => ({
        ...l,
        candidates: l.candidates.filter(
          (c) => (claimedBy.get(c.transactionId) ?? l.recordId) === l.recordId,
        ),
      })),
    );

    // What the person compares before linking: the movement's description. The amount and
    // currency are the line's, which the candidate already matches (same account, value, money).
    const offered = [...linkCandidates.values()].map((c) => c.transactionId);
    const movements = new Map(
      (
        offered.length
          ? await this.prisma.transaction.findMany({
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
                  amount: r.amount ?? "",
                  currency: r.currency ?? accountCurrency,
                },
              }
            : null,
        recordedCardPayment: recorded
          ? { linkTo: recorded.transactionId }
          : null,
        cardCredit: r.cardCredit && {
          existingPayment,
          suggestion:
            r.verdict === "EXACT"
              ? null
              : suggestCardLine(r.description, existingPayment !== null),
        },
      };
    });
  }

  /** Lote visível se a conta a que pertence for visível (ADR-0046). */
  async assertBatchVisible(householdId: string, batchId: string, viewer: Viewer): Promise<void> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId, ...visibleByAccountField(hidden) },
      select: { id: true },
    });
    if (!batch) throw new NotFoundException('Importação não encontrada.');
  }

  /** Conta de destino de uma importação tem de ser visível. */
  assertAccountVisible(householdId: string, accountId: string, viewer: Viewer): Promise<void> {
    return assertAccountIdsVisible(this.prisma, householdId, [accountId], viewer);
  }

  async getPreview(
    householdId: string,
    batchId: string,
    viewer: Viewer,
    filters: { limit?: number; cursor?: string } = {},
  ) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, householdId, ...visibleByAccountField(hidden) },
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

    // Line errors are not stored: they are read again from the preserved file.
    const reread = await this.rereadErrors(
      householdId,
      batch,
      batch.account?.currency ?? "",
    );
    for (const line of normalized) {
      line.errors = storedLineErrors(
        line,
        batch.account?.currency ?? "",
        reread.get(line.lineNumber) ?? [],
      );
    }

    const preview = await this.buildPreview(
      householdId,
      batchId,
      batch.accountId,
      normalized,
    );
    // The whole batch is analysed above (duplicates depend on every line); only the
    // page of lines is returned. A cursor that is not a line of this batch, of any
    // household, answers an empty page: it says nothing about the other lines.
    const limit = pageSize(filters.limit);
    const index = filters.cursor ? preview.findIndex((r) => r.id === filters.cursor) : -1;
    const rest = filters.cursor && index === -1 ? [] : preview.slice(index + 1);
    const page = toCursorPage(rest.slice(0, limit + 1), limit);
    const pageIds = new Set(page.items.map((r) => r.id));

    const destinations = await this.destinations(
      householdId,
      records.filter((r) => pageIds.has(r.id)),
    );

    return {
      batchId,
      account: batch.account,
      status: batch.status,
      records: page.items.map((r) => ({
        ...r,
        destination: destinations.get(r.id)!,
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
  private async destinations(
    householdId: string,
    records: Array<{
      id: string;
      isImported: boolean;
      refusal: "REFUSED" | "SKIPPED" | null;
      refusalReason: string | null;
    }>,
  ) {
    const ids = records.map((r) => r.id);
    const [own, linked] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { householdId, importedRecordId: { in: ids } },
        select: { id: true, status: true, importedRecordId: true },
      }),
      this.prisma.importedRecordLink.findMany({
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
    const movements = new Map(
      own.map((t) => [t.importedRecordId!, { id: t.id, status: t.status }]),
    );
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
            refusal: refused ? { kind: refused, reason: r.refusalReason } : null,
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
  private async rereadErrors(
    householdId: string,
    batch: {
      accountId: string | null;
      fileId: string | null;
      columnMapping: Prisma.JsonValue;
    },
    accountCurrency: string,
  ): Promise<Map<number, string[]>> {
    const none = new Map<number, string[]>();
    if (!batch.fileId) return none;
    const file = await this.prisma.fileObject.findFirst({
      where: { id: batch.fileId, householdId },
      select: { storageKey: true, sha256: true, textEncoding: true },
    });
    if (!file) return none;
    let content: string;
    try {
      const bytes = await this.storage.get(householdId, file.storageKey);
      if (createHash("sha256").update(bytes).digest("hex") !== file.sha256)
        return none;
      // Files stored before the encoding was kept are UTF-8 text.
      content = file.textEncoding
        ? new TextDecoder(file.textEncoding).decode(bytes)
        : bytes.toString("utf8");
    } catch {
      return none;
    }

    // An old file the current reader rejects must not fail the preview either.
    try {
      const mapping = batch.columnMapping as unknown as ColumnMapping;
      const { records, table, brazil } = readStatement(content, mapping);
      const rows = brazil
        ? brazil.rows
        : toRows(table ? table.records : records).rows;
      const lines = normalizeRows(
        rows,
        brazil ? brazil.mapping : mapping,
        batch.accountId!,
        accountCurrency,
      );
      return new Map(lines.map((l) => [l.lineNumber, l.errors]));
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return none;
    }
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
      benefitKind?: "TOP_UP" | "REVERSAL";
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
      select: { id: true, accountId: true, status: true, createdAt: true },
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
    // Each line is atomic on its own: a refused line is reported and the others go on.
    // Every selection ends in exactly one of the three.
    const errors: ImportLineError[] = [];
    const skippedLines: ConfirmResult["skippedLines"] = [];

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
    const rank = (s: (typeof selections)[number]) =>
      s.linkToTransactionId ? 0 : s.separateMovement ? 2 : 1;
    const ordered = [...selections].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (lineNumbers.get(a.recordId) ?? 0) - (lineNumbers.get(b.recordId) ?? 0),
    );

    for (const selection of ordered) {
      try {
        const record = await this.prisma.importedRecord.findFirst({
          where: { id: selection.recordId, batchId },
        });

        const done = (booked: boolean) => {
          if (booked) imported += 1;
          else
            skippedLines.push({
              recordId: selection.recordId,
              reason: ALREADY_IMPORTED,
            });
        };
        if (!record)
          throw new NotFoundException("Linha não encontrada nesta importação.");
        if (record.isImported) {
          done(false);
          continue;
        }
        if (!record.parsedAmount || !record.parsedDate) {
          throw new BadRequestException(UNREAD_LINE);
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
        if (!record.parsedDescription)
          throw new BadRequestException(EMPTY_DESCRIPTION);

        const amount = record.parsedAmount;
        const isExpense = amount.isNegative();
        const absolute = amount.abs().toString();
        // On a credit card a positive line is a refund or a statement payment, as
        // the person says. Without a choice it is not imported; loading the file
        // again offers it, since only imported lines count as duplicates.
        const isCardCredit = target.type === "CREDIT_CARD" && !isExpense;
        if (isCardCredit && !selection.cardLine) {
          throw new BadRequestException(
            "Indique se esta linha é um reembolso ou o pagamento de uma fatura.",
          );
        }
        if (isCardCredit && selection.cardLine === "PAYMENT") {
          done(
            await this.importCardPayment(
              householdId,
              batchId,
              batch.accountId,
              fileRule,
              record,
              selection,
              target.currency,
              batch.createdAt,
              actorId,
            ),
          );
          continue;
        }
        // On a benefit card a positive line is a top-up or a refund of a purchase.
        const benefitCredit =
          isBenefit && !isExpense ? selection.benefitKind : undefined;
        if (isBenefit && !isExpense && !benefitCredit) {
          throw new BadRequestException(
            "Indique se este valor é um carregamento ou um estorno.",
          );
        }
        if (
          benefitCredit === "REVERSAL" &&
          !selection.reversalOfTransactionId
        ) {
          throw new BadRequestException(
            "Escolha a compra que este estorno devolve.",
          );
        }
        if (!benefitCredit && !selection.categoryId) {
          throw new BadRequestException(
            "Escolha uma categoria para esta linha.",
          );
        }
        const currency = record.parsedCurrency ?? target.currency;

        const claimed = await this.prisma.$transaction(async (tx) => {
          // Importing a statement again, an overlapping export or two previews of one
          // file must not move money twice. The account lock makes concurrent
          // confirmations queue.
          // Lock order of every confirmation, skipping what a line does not need:
          // 1 import queue, 2 movement row, 3 benefit category, 4 card, 5 account row.
          // It follows the order of manual writes, so neither side can deadlock.
          await this.lockImportQueues(tx, batch.accountId!);

          const reversalOfId =
            benefitCredit === "REVERSAL"
              ? selection.reversalOfTransactionId!
              : undefined;
          if (reversalOfId)
            await this.lockMovement(tx, householdId, reversalOfId);
          const topUpCategoryId =
            benefitCredit === "TOP_UP"
              ? await ensureTopUpCategory(tx, householdId)
              : undefined;
          if (target.type === "CREDIT_CARD") {
            const card = await tx.card.findFirst({
              where: { householdId, accountId: batch.accountId! },
              select: { id: true },
            });
            if (card) await this.cards.lockCard(card.id, tx);
          }
          // Manual entry takes none of the locks above: this row makes it wait, or
          // makes this line wait and then see it. Taken before any duplicate is read.
          await this.lockAccountRow(tx, householdId, batch.accountId!);

          const repeats = !(await this.acceptsLine(
            tx,
            householdId,
            batch.accountId!,
            batchId,
            target.currency,
            fileRule,
            record,
          ));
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
            categoryId = (
              await assertReversible(
                tx,
                householdId,
                batch.accountId!,
                reversalOfId,
                absolute,
                record.parsedDate!,
                currency,
              )
            ).categoryId;
          }

          // Money that paid a card must not leave the bank a second time as an expense.
          if (isExpense && target.type !== "CREDIT_CARD" && !isBenefit) {
            const paid = await this.cardPaymentsFrom(
              tx,
              householdId,
              batch.accountId!,
              record.parsedAmount!,
              record.parsedDate!,
            );
            if (paid.length > 0) {
              if (!selection.notRecordedMovement) {
                throw new BadRequestException(
                  `${RECORDED_MOVEMENT} esta saída parece um pagamento de cartão já registado. Ligue a linha a esse pagamento; se é outro movimento, assinale-o.`,
                );
              }
              overridden = true;
            }
          }
          // A movement of this account the line may repeat: booked after the preview
          // (D9), or already there when it was previewed (IMP-010, the same signal the
          // preview flags as «Talvez duplicado»). Same declaration either way.
          const near =
            currency.toUpperCase() === target.currency.toUpperCase()
              ? await this.recordedNear(
                  tx,
                  householdId,
                  batch.accountId!,
                  record.parsedAmount!,
                  record.parsedDate!,
                  batch.createdAt,
                )
              : null;
          if (near) {
            if (!selection.notRecordedMovement) {
              throw new BadRequestException(
                near === "SINCE_PREVIEW"
                  ? RECORDED_SINCE_PREVIEW
                  : RECORDED_BEFORE_PREVIEW,
              );
            }
            overridden = true;
          }
          // A refusal further down rolls this back with the rest.
          await this.auditDeclaration(
            tx,
            householdId,
            batchId,
            record.id,
            overridden,
            selection,
            actorId,
          );

          if (currency.toUpperCase() !== target.currency.toUpperCase()) {
            throw new BadRequestException(
              `A linha está em ${currency.toUpperCase()} e a conta em ${target.currency}.`,
            );
          }
          // Same rule as manual entry: money out takes a category of expense, money
          // in (card refunds too) one of income. Benefit credits have their own.
          if (!benefitCredit) {
            const category = await tx.category.findFirst({
              where: { id: categoryId, householdId },
              select: { type: true },
            });
            if (!category)
              throw new NotFoundException("Categoria não encontrada.");
            const expected = isExpense ? "EXPENSE" : "INCOME";
            if (category.type !== expected) {
              throw new BadRequestException(
                isExpense
                  ? "Uma saída precisa de uma categoria de despesa."
                  : "Uma entrada ou devolução precisa de uma categoria de receita.",
              );
            }
          }
          // Charges and refunds on a card account enter the statement of their date.
          const cardStatementId =
            target.type === "CREDIT_CARD"
              ? await this.cards.statementForAccount(
                  tx,
                  householdId,
                  batch.accountId!,
                  record.parsedDate!,
                )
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

          if (cardStatementId)
            await this.cards.recalculateStatement(cardStatementId, tx);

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
          await this.countLine(tx, householdId, batchId, record.id, actorId);
          return true;
        });

        done(claimed);
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        errors.push({ recordId: selection.recordId, message: error.message });
      }
    }

    // Why each selection did not book is kept on the line (TRC-008). A line that
    // booked, or was linked, loses any reason an earlier confirmation stored.
    const failed = new Map<string, { refusal: "REFUSED" | "SKIPPED"; refusalReason: string }>();
    for (const e of errors) failed.set(e.recordId, { refusal: "REFUSED", refusalReason: e.message });
    for (const s of skippedLines) failed.set(s.recordId, { refusal: "SKIPPED", refusalReason: s.reason });
    const booked = ordered.map((s) => s.recordId).filter((id) => !failed.has(id));
    // Annotations only: each line's movement is already settled above, so no transaction is needed.
    if (booked.length > 0)
      await this.prisma.importedRecord.updateMany({
        where: { batchId, id: { in: booked } },
        data: { refusal: null, refusalReason: null },
      });
    for (const [id, data] of failed)
      await this.prisma.importedRecord.updateMany({ where: { batchId, id }, data });

    // The counter and the audit of each line were written with it. Here only the
    // batch closes: not while any line is still refused (from this confirmation or
    // an earlier one), since it can be corrected and retried, and not when nothing
    // was chosen.
    if (selections.length > 0) {
      const stillRefused = await this.prisma.importedRecord.count({
        where: { batchId, refusal: "REFUSED", isImported: false },
      });
      await this.prisma.importBatch.update({
        where: { id: batchId },
        data:
          stillRefused > 0
            ? { status: "PREVIEWED" }
            : { status: "CONFIRMED", confirmedAt: new Date() },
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
          changedFields: ["status"],
        },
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
   * Counts and audits one booked line in its own transaction, so an interrupted
   * confirmation never leaves movements the batch and the audit do not know.
   */
  private async countLine(
    tx: Prisma.TransactionClient,
    householdId: string,
    batchId: string,
    recordId: string,
    actorId?: string,
  ): Promise<void> {
    await tx.importBatch.update({
      where: { id: batchId },
      data: { importedRecords: { increment: 1 } },
    });
    await tx.auditEvent.create({
      data: {
        id: newId(),
        householdId,
        actorType: "HUMAN",
        actorId,
        action: "import.line_confirmed",
        entityType: "ImportBatch",
        entityId: batchId,
        reason: `importedRecord=${recordId}`,
      },
    });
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
    return rows.map((p) => ({
      transactionId: p.transactionId,
      date: p.transaction.date,
    }));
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
    fileRule: FileRule,
    record: {
      id: string;
      parsedAmount: Prisma.Decimal | null;
      parsedDate: Date | null;
      parsedCurrency: string | null;
      externalId: string | null;
      parsedDescription: string | null;
    },
    selection: {
      paymentFromAccountId?: string;
      statementId?: string;
      separateMovement?: boolean;
      notRecordedMovement?: boolean;
      allowExcess?: boolean;
    },
    currency: string,
    previewedAt: Date,
    actorId?: string,
  ): Promise<boolean> {
    if (
      !selection.paymentFromAccountId ||
      (!selection.statementId && !selection.allowExcess)
    ) {
      throw new BadRequestException(
        "Escolha a conta de onde saiu o pagamento e a fatura paga.",
      );
    }
    if (
      record.parsedCurrency &&
      record.parsedCurrency.toUpperCase() !== currency.toUpperCase()
    ) {
      throw new BadRequestException("A moeda da linha não é a do cartão.");
    }
    const card = await this.prisma.card.findFirst({
      where: { householdId, accountId },
      select: { id: true },
    });
    if (!card)
      throw new BadRequestException(
        "Esta conta de cartão não tem um cartão com faturas.",
      );

    // Lower case, as stored: another spelling of the same id would queue elsewhere.
    const fromAccountId = selection.paymentFromAccountId.toLowerCase();
    return this.prisma.$transaction(async (tx) => {
      // Both statements of this money wait here: the card's and the bank's.
      await this.lockImportQueues(tx, accountId, fromAccountId);
      const claim = await tx.importedRecord.updateMany({
        where: { id: record.id, isImported: false },
        data: { isImported: true },
      });
      if (claim.count !== 1) return false;
      // Under the card lock and the source account: a payment or an expense
      // recorded meanwhile is seen here.
      await this.cards.lockCard(card.id, tx);
      await this.lockAccountRow(tx, householdId, fromAccountId);
      // The same rule as any other line, before any money moves.
      const repeats = !(await this.acceptsLine(
        tx,
        householdId,
        accountId,
        batchId,
        currency,
        fileRule,
        record,
      ));
      if (repeats && !selection.separateMovement) {
        throw new BadRequestException(
          `${IMPORTED_LINE} esta linha do extrato já foi importada. Se é outro pagamento, assinale-o como movimento separado.`,
        );
      }
      const existing = await this.cardPaymentsFrom(
        tx,
        householdId,
        accountId,
        record.parsedAmount!,
        record.parsedDate!,
      );
      if (existing.length > 0 && !selection.notRecordedMovement) {
        throw new BadRequestException(
          `${RECORDED_MOVEMENT} já está registado um pagamento com este valor em datas próximas. Ligue a linha a esse pagamento; se é outro movimento, assinale-o.`,
        );
      }
      const since = await this.recordedSince(
        tx,
        householdId,
        accountId,
        record.parsedAmount!,
        record.parsedDate!,
        previewedAt,
      );
      if (since && !selection.notRecordedMovement)
        throw new BadRequestException(RECORDED_SINCE_PREVIEW);
      // The same money may already be in the ledger as an expense of the bank
      // account (its statement imported first): paying again would take it twice.
      const asExpense = await tx.posting.count({
        where: {
          accountId: fromAccountId,
          amount: record.parsedAmount!.negated(),
          transaction: {
            householdId,
            kind: "EXPENSE",
            status: { not: "CANCELLED" },
            date: around(record.parsedDate!),
          },
        },
      });
      if (asExpense > 0 && !selection.notRecordedMovement) {
        throw new BadRequestException(
          `${RECORDED_MOVEMENT} já existe uma despesa com este valor, em datas próximas, na conta de origem. Se é este pagamento, anule essa despesa em Transações e confirme de novo; se é outro movimento, assinale-o.`,
        );
      }
      const overridden =
        repeats || existing.length > 0 || since || asExpense > 0;
      await this.auditDeclaration(
        tx,
        householdId,
        batchId,
        record.id,
        overridden,
        selection,
        actorId,
      );
      const payment = await this.transactions.payCardStatementInTx(
        tx,
        householdId,
        {
          cardId: card.id,
          fromAccountId,
          amount: record.parsedAmount!.toString(),
          date: record.parsedDate!,
          statementId: selection.statementId,
          allowExcess: selection.allowExcess,
        },
        actorId,
        {
          provenance: "NORMALIZED",
          importedRecordId: record.id,
          idempotencyKey: `import:${record.id}`,
          // What the person saw in the preview is what gets recorded (TRC-021).
          ...(record.parsedDescription
            ? { description: record.parsedDescription }
            : {}),
        },
      );
      await tx.reconciliationMatch.create({
        data: {
          id: newId(),
          transactionId: payment.id,
          score: 100,
          state: "MATCHED",
          scoreDetail: {
            source: "import",
            importedRecordId: record.id,
            reason: "Pagamento de fatura confirmado na importação.",
          },
          isConfirmed: true,
          confirmedAt: new Date(),
          confirmedBy: actorId,
        },
      });
      await this.countLine(tx, householdId, batchId, record.id, actorId);
      return true;
    });
  }

  /**
   * An equal movement of the account, within three days, recorded after the file
   * was previewed and standing for none of its statement lines. What this
   * confirmation books holds a line, so it never counts.
   */
  private async recordedSince(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    amount: Prisma.Decimal,
    date: Date,
    since: Date,
  ): Promise<boolean> {
    const found = await tx.posting.count({
      where: {
        accountId,
        amount,
        transaction: {
          householdId,
          status: { not: "CANCELLED" },
          date: {
            gte: new Date(date.getTime() - 3 * 86_400_000),
            lte: new Date(date.getTime() + 3 * 86_400_000),
          },
          createdAt: { gt: since },
          NOT: holdsLineOf(accountId),
        },
      },
    });
    return found > 0;
  }

  /**
   * A movement of this account with the same amount within ±3 days that is not
   * yet the line of an import: «SINCE_PREVIEW» when one was booked after the
   * preview, «BEFORE_PREVIEW» when it was already there. Null when there is none.
   */
  private async recordedNear(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    amount: Prisma.Decimal,
    date: Date,
    since: Date,
  ): Promise<"SINCE_PREVIEW" | "BEFORE_PREVIEW" | null> {
    const rows = await tx.posting.findMany({
      where: {
        accountId,
        amount,
        transaction: {
          householdId,
          status: { not: "CANCELLED" },
          date: {
            gte: new Date(date.getTime() - 3 * 86_400_000),
            lte: new Date(date.getTime() + 3 * 86_400_000),
          },
          NOT: holdsLineOf(accountId),
        },
      },
      select: { transaction: { select: { createdAt: true } } },
    });
    if (rows.length === 0) return null;
    return rows.some((r) => r.transaction.createdAt > since)
      ? "SINCE_PREVIEW"
      : "BEFORE_PREVIEW";
  }

  /** Step 1: one queue per account for what imports write, always taken sorted by id. */
  private async lockImportQueues(
    tx: Prisma.TransactionClient,
    ...accountIds: string[]
  ): Promise<void> {
    for (const accountId of [...new Set(accountIds)].sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import:${accountId}`}))`;
    }
  }

  /** Step 2: the row cancelling a movement takes. */
  private async lockMovement(
    tx: Prisma.TransactionClient,
    householdId: string,
    transactionId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
  }

  /**
   * Step 5, one account only: conflicts with the FOR SHARE the ledger takes for
   * every new movement, and not with the key locks of foreign keys.
   */
  private async lockAccountRow(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM financial_accounts WHERE id = ${accountId}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
  }

  /**
   * Imported lines of the account that still stand for a movement and could be
   * one of these: same date and value, or same bank identifier. Cancelled
   * movements do not count.
   */
  private async standingCopies(
    client: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    batchId: string,
    accountCurrency: string,
    lines: Array<{ parsedDate: Date | null; externalId: string | null }>,
  ): Promise<StandingCopy[]> {
    const dates = [
      ...new Set(
        lines.flatMap((l) => (l.parsedDate ? [l.parsedDate.getTime()] : [])),
      ),
    ].map((t) => new Date(t));
    const ids = [
      ...new Set(lines.flatMap((l) => (l.externalId ? [l.externalId] : []))),
    ];
    const rows = await client.importedRecord.findMany({
      where: {
        batch: { householdId, accountId },
        AND: [
          standingLines,
          { OR: [{ parsedDate: { in: dates } }, { externalId: { in: ids } }] },
        ],
      },
      orderBy: [{ batchId: "asc" }, { lineNumber: "asc" }],
    });
    return rows.map((r) => ({
      ...ruleContent(r, accountCurrency),
      sameBatch: r.batchId === batchId,
    }));
  }

  /** The preview's rule, read again under the account lock. */
  private async acceptsLine(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    batchId: string,
    accountCurrency: string,
    fileRule: FileRule,
    record: { id: string; parsedDate: Date | null; externalId: string | null },
  ): Promise<boolean> {
    // Only the copies of this line's date or identifier can change its verdict.
    const copies = await this.standingCopies(
      tx,
      householdId,
      accountId,
      batchId,
      accountCurrency,
      [record],
    );
    return fileRule(copies)(record.id).accepted;
  }

  /**
   * One event for a booked line: that a check was overridden, or else that the
   * person declared another movement although no check needed it.
   */
  private async auditDeclaration(
    tx: Prisma.TransactionClient,
    householdId: string,
    batchId: string,
    recordId: string,
    overridden: boolean,
    declarations: { separateMovement?: boolean; notRecordedMovement?: boolean },
    actorId?: string,
  ): Promise<void> {
    if (
      !overridden &&
      !declarations.separateMovement &&
      !declarations.notRecordedMovement
    )
      return;
    await tx.auditEvent.create({
      data: {
        id: newId(),
        householdId,
        actorType: "HUMAN",
        actorId,
        action: overridden
          ? "import.duplicate_overridden"
          : "import.duplicate_declared",
        entityType: "ImportBatch",
        entityId: batchId,
        reason: `importedRecord=${recordId}`,
      },
    });
  }

  /**
   * Links an imported record to an EXISTING ledger transaction instead of
   * creating a new one. The transaction's values are never changed: only the
   * link and a confirmed reconciliation match are written. Refuses (nothing
   * written) when the target is not an equivalent movement of this household and
   * account still without a line of this account; returns false when the line
   * itself was already imported.
   */
  private async linkRecord(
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
    const posting = await this.prisma.posting.findFirst({
      where: {
        accountId,
        amount: record.parsedAmount as never,
        transactionId,
        // One line of each account per movement.
        transaction: {
          householdId,
          status: { not: "CANCELLED" },
          NOT: holdsLineOf(accountId),
        },
      },
      select: {
        id: true,
        currency: true,
        transaction: { select: { date: true } },
      },
    });
    if (!posting) {
      // The same line confirmed at the same moment: it is the one holding the movement.
      if (
        (await this.prisma.importedRecord.count({
          where: { id: record.id, isImported: true },
        })) > 0
      )
        return false;
      throw new BadRequestException(UNLINKABLE);
    }
    // The same value far away in time is not evidence of the same payment.
    const window = around(record.parsedDate!);
    if (
      posting.transaction.date < window.gte ||
      posting.transaction.date > window.lte
    ) {
      throw new BadRequestException(
        "Não é possível ligar a linha a esse movimento: as datas estão a mais de 5 dias uma da outra.",
      );
    }
    // The same number in another currency is not the same money.
    const lineCurrency = (
      record.parsedCurrency ?? accountCurrency
    ).toUpperCase();
    if (
      lineCurrency !== accountCurrency.toUpperCase() ||
      posting.currency.toUpperCase() !== lineCurrency
    ) {
      throw new BadRequestException(
        `Não é possível ligar com moedas diferentes: a linha está em ${lineCurrency}, a conta em ${accountCurrency} e o movimento em ${posting.currency}.`,
      );
    }

    // Checked again inside, under the import queue and the row lock cancelling takes: two lines can
    // never claim one movement, nor one line be used twice.
    return this.prisma.$transaction(async (tx) => {
      // A link creates no posting: steps 1 and 2 only.
      await this.lockImportQueues(tx, accountId);
      await this.lockMovement(tx, householdId, transactionId);
      await this.lockAccountRow(tx, householdId, accountId);
      // The same rule as the creation of a line: a copy of a line already imported is not
      // linked again, whichever movement it is aimed at. Checked before anything is written.
      const repeats = !(await this.acceptsLine(
        tx,
        householdId,
        accountId,
        batchId,
        accountCurrency,
        fileRule,
        record,
      ));
      if (repeats) return false;
      const claim = await tx.importedRecord.updateMany({
        where: { id: record.id, isImported: false },
        data: { isImported: true },
      });
      if (claim.count !== 1) return false;
      const movement = await tx.transaction.findFirst({
        where: {
          id: transactionId,
          householdId,
          status: { not: "CANCELLED" },
          postings: {
            some: { accountId, amount: record.parsedAmount as never },
          },
          date: window,
          NOT: holdsLineOf(accountId),
        },
        select: { importedRecordId: true },
      });
      // Thrown, so the claim is undone.
      if (!movement) throw new BadRequestException(UNLINKABLE);
      if (movement.importedRecordId === null) {
        await tx.transaction.update({
          where: { id: transactionId },
          data: { importedRecordId: record.id },
        });
      } else {
        // The other side already holds the movement: this line joins it (D16).
        await tx.importedRecordLink.create({
          data: {
            id: newId(),
            householdId,
            importedRecordId: record.id,
            transactionId,
          },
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
      await this.countLine(tx, householdId, batchId, record.id, actorId);
      return true;
    });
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
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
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
