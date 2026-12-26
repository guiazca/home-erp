import { BadRequestException } from '@nestjs/common';
import type { ColumnMapping } from './csv-parser';
import { readOfx } from './ofx-reader';
import type { OfxStatement } from './ofx-reader';
import type { DetectedFormat } from './statement-format';

/**
 * Turns an OFX or PDF statement into the CSV the importer already reads (issue #282).
 * Nothing is guessed: a line that does not say exactly what is needed is refused with
 * its number, and the rest of the file is not imported around it.
 */

/** Fixed layout of the CSV produced here. The importer reads it like any other file. */
export const CONVERTED_MAPPING: ColumnMapping = {
  date: 'date',
  description: 'description',
  amount: 'amount',
  externalId: 'externalId',
  dateFormat: 'ISO',
  decimalSeparator: '.',
};

const HEADER = 'date;description;amount;externalId';

/** A field with a separator, quote or line break is quoted, and its quotes doubled. */
function field(value: string | null): string {
  const text = value ?? '';
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * OFX lines with a problem keep every field that was readable: only the unreadable one is left
 * empty, so the importer refuses the line on that field and the person still sees the value
 * (senior review, 01 IMP-R09).
 */
export function ofxToCsv(statement: OfxStatement): string {
  const rows = statement.lines.map((line) => {
    return [field(line.date), field(line.description), field(line.amount), field(line.externalId)].join(';');
  });
  return [HEADER, ...rows].join('\n');
}

/** Reads an OFX file. Its currency is returned so the caller can check it against the account. */
export function readOfxStatement(text: string): OfxStatement {
  const result = readOfx(text);
  if (!result.ok) throw new BadRequestException({ messageCode: result.code });
  return result.statement;
}

/**
 * A PDF line that is a transaction: ISO date, description, signed amount with two
 * places and a dot. Anything else (headers, totals, pages, multi-line entries) is
 * not guessed at, and the whole file is refused so that nothing is lost silently.
 */
// The description starts and ends with a non-blank and is bounded, so no two parts of the pattern
// can match the same blanks: a line of blanks is refused in linear time (senior review, 01 IMP-R11).
const PDF_TRANSACTION = /^(\d{4}-\d{2}-\d{2})\s+([^\s](?:.{0,400}?[^\s])?)\s+([+-]?\d+\.\d{2})$/;

export function pdfTextToCsv(text: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  const rows: string[] = [];
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (line === '') return;
    const match = PDF_TRANSACTION.exec(line);
    if (!match) {
      throw new BadRequestException({ messageCode: 'IMPORT_PDF_LAYOUT_UNSUPPORTED', messageParams: { line: index + 1 } });
    }
    const [, date, description, amount] = match;
    rows.push([field(date!), field(description!), field(amount!), field(null)].join(';'));
  });
  if (rows.length === 0) throw new BadRequestException({ messageCode: 'IMPORT_PDF_NO_TEXT' });
  return [HEADER, ...rows].join('\n');
}

/**
 * A statement is a few pages of text. The PDF is compressed, so the upload limit does not bound
 * what it expands into: these limits do, for the pages read and the text kept (FIN-016).
 * The PDF layout read here is experimental: one synthetic line format, no known bank's.
 */
const MAX_PDF_PAGES = 200;
const MAX_PDF_TEXT = 2_000_000;

/**
 * Text of a PDF with a text layer. Scanned or damaged files have none, or cannot be
 * read at all: both are refused, never OCR'd or guessed.
 */
export async function extractPdfText(bytes: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  let text: string;
  try {
    const document = await getDocumentProxy(new Uint8Array(bytes));
    if (document.numPages > MAX_PDF_PAGES) throw new BadRequestException({ messageCode: 'IMPORT_PDF_TOO_LARGE' });
    const result = await extractText(document, { mergePages: true });
    text = result.text;
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException({ messageCode: 'IMPORT_PDF_UNREADABLE' });
  }
  if (text.length > MAX_PDF_TEXT) throw new BadRequestException({ messageCode: 'IMPORT_PDF_TOO_LARGE' });
  if (text.trim() === '') throw new BadRequestException({ messageCode: 'IMPORT_PDF_NO_TEXT' });
  return text;
}

/**
 * The CSV an OFX or PDF statement turns into, or null for text that is already CSV.
 * OFX must declare the account's currency; a PDF has none of its own, so its amounts
 * take the account's currency and the review shows them before anything is posted.
 */
export async function convertStatement(
  format: DetectedFormat,
  statement: { bytes: Buffer; content: string },
  accountCurrency: string,
): Promise<{ content: string } | null> {
  if (format === 'text' || format === 'binary') return null;
  if (format === 'ofx') {
    const ofx = readOfxStatement(statement.content);
    if (ofx.currency === null) throw new BadRequestException({ messageCode: 'IMPORT_STATEMENT_CURRENCY_MISSING' });
    if (ofx.currency !== accountCurrency.toUpperCase()) {
      throw new BadRequestException({
        messageCode: 'IMPORT_STATEMENT_CURRENCY_MISMATCH',
        messageParams: { statementCurrency: ofx.currency, accountCurrency },
      });
    }
    return { content: ofxToCsv(ofx) };
  }
  return { content: pdfTextToCsv(await extractPdfText(statement.bytes)) };
}
