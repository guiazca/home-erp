import { BadRequestException, } from "@nestjs/common";
import type { ColumnMapping } from "./csv-parser";
import { reason, type Reason } from "./reason";
import {

  detectDelimiter,

  readCsv,

  type NormalizedRecord,
} from "./csv-parser";
import {  locateMillenniumTable, } from "./millennium-bcp";
import {   detectBrazilStatement } from "./brazil-banks";

/**
 * Quotes never tell two lines apart: the reader used until R2.6 deleted the ones
 * inside an unquoted field, so what is already stored may not have them. They
 * are removed, not turned into a space, from every value that is compared.
 */
export const withoutQuotes = (value: string): string => value.replaceAll('"', "");

/** An imported record as the duplicate rule reads it. */
export const ruleContent = (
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

export const MAX_PHYSICAL_LINES = 20_000;

export type StatementEncoding = "utf-8" | "windows-1252";

export const UTF16_REFUSED =
  "O ficheiro parece estar em UTF-16. Grave-o como texto UTF-8 (ou Windows-1252) e carregue-o de novo.";

/**
 * The original bytes of a statement and the text read from them (IMP-021). A client
 * that sends bytes says how it read them, and the text must be exactly what those
 * bytes decode to. Without bytes, the text is stored as UTF-8, as before.
 */
export function statementBytes(input: {
  content?: string;
  contentBase64?: string;
  encoding?: StatementEncoding;
}): { bytes: Buffer; content: string; encoding: StatementEncoding | null } {
  if (input.contentBase64 === undefined) {
    if (input.content === undefined)
      throw new BadRequestException({ message: "Envie o conteúdo do ficheiro.", messageCode: 'IMPORT_CONTENT_REQUIRED' });
    return { bytes: Buffer.from(input.content, "utf8"), content: input.content, encoding: null };
  }
  if (!input.encoding)
    throw new BadRequestException({ message: "Indique a codificação em que o ficheiro foi lido.", messageCode: 'IMPORT_ENCODING_REQUIRED' });
  const bytes = Buffer.from(input.contentBase64, "base64");
  const first = bytes[0];
  const second = bytes[1];
  if ((first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff))
    throw new BadRequestException({ message: UTF16_REFUSED, messageCode: 'IMPORT_UTF16_REFUSED' });
  let content: string;
  try {
    content = new TextDecoder(input.encoding, { fatal: input.encoding === "utf-8" }).decode(bytes);
  } catch {
    throw new BadRequestException(
      { message: "O ficheiro não é UTF-8 válido. Grave-o como UTF-8 e carregue-o de novo.", messageCode: 'IMPORT_NOT_UTF8' },
    );
  }
  if (input.content !== undefined && input.content !== content)
    throw new BadRequestException({ message: "O texto enviado não corresponde ao ficheiro original.", messageCode: 'IMPORT_CONTENT_MISMATCH' });
  return { bytes, content, encoding: input.encoding };
}

/** Refuses a line whose occurrence the account already holds, and says what to do. */
/**
 * PostgreSQL cannot store a NUL and rewrites a lone surrogate, so neither may
 * reach it: refuse the request and say where, instead of failing with a 500.
 */
export function assertStorableText(input: {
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
      { message: `O ficheiro tem um carácter nulo ou inválido na linha ${line}. Grave-o como texto UTF-8 (não UTF-16) e carregue-o de novo.`, messageCode: 'IMPORT_NUL_BYTE', messageParams: { line } },
    );
  }
  // U+FFFD is the Unicode replacement character, indicating encoding issues.
  // This typically occurs when a file is in a non-UTF-8 encoding (e.g., Windows-1252, Latin-1)
  // but is interpreted as UTF-8.
  const replacementChar = '�';
  if (input.content.includes(replacementChar)) {
    const line = input.content.slice(0, input.content.indexOf(replacementChar)).split(/\r\n|\r|\n/).length;
    throw new BadRequestException(
      { message: `O ficheiro tem caracteres corrompidos (codificação) na linha ${line}. Grave-o como texto UTF-8 (não Windows-1252 nem UTF-16) e carregue-o de novo.`, messageCode: 'IMPORT_ENCODING_CORRUPTED', messageParams: { line } },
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
      { message: "O nome do ficheiro ou o mapeamento têm caracteres nulos ou inválidos.", messageCode: 'IMPORT_NAME_OR_MAPPING_INVALID' },
    );
  }
}

/** What was read again, completed with what the stored values alone prove. */
export function storedLineErrors(
  line: NormalizedRecord,
  accountCurrency: string,
  reread: Reason[],
): Reason[] {
  const errors = [...reread];
  const hasEmptyDescription = errors.some((e) => e.code === "IMPORT_LINE_EMPTY_DESCRIPTION");
  if (!line.description && !hasEmptyDescription)
    errors.push(reason("IMPORT_LINE_EMPTY_DESCRIPTION"));
  if (
    errors.length === 0 &&
    line.currency &&
    line.currency.toUpperCase() !== accountCurrency.toUpperCase()
  ) {
    errors.push(
      reason("IMPORT_REASON_OTHER_CURRENCY_LINE", { currency: line.currency, accountCurrency }),
    );
  }
  if (errors.length === 0 && (!line.date || line.amount === null))
    errors.push(reason("IMPORT_LINE_UNREAD"));
  return errors;
}

/** Splits the file with the separator its own layout asks for, and recognises the bank. */
export function readStatement(content: string, mapping: ColumnMapping) {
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
