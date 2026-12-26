import type { ColumnMapping } from '../../../lib/api';
import { guessColumn, hintBrazilBank } from './import-detection';
import { readStatement, toBase64, type StatementEncoding } from './decode-statement';

/** Each file starts from this: nothing chosen for one file applies to the next. */
export const DEFAULT_MAPPING: ColumnMapping = {
  date: '',
  description: '',
  dateFormat: 'DMY',
  decimalSeparator: ',',
};

/** The original bytes as they were read, with the text encoding when the file is text. */
export type OriginalFile = { base64: string; encoding?: StatementEncoding };

export type ReadStatementFile =
  | { kind: 'refused'; reason: 'unreadable' | 'noColumns' }
  /** A statement the server recognises by itself: only the bank and the account are confirmed. */
  | { kind: 'detected'; content: string; original: OriginalFile; bank: string }
  | {
      kind: 'mapping';
      content: string;
      original: OriginalFile;
      headers: string[];
      mapping: ColumnMapping;
      amountMode: 'single' | 'split';
    };

/** What the screen does with the bytes of a chosen file, before anything is sent. */
export function interpretStatementFile(buffer: ArrayBuffer): ReadStatementFile {
  // A PDF is binary: it is sent as its bytes, and the server reads its text (issue #282).
  if (new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(5, buffer.byteLength))) === '%PDF-') {
    return { kind: 'detected', content: '', original: { base64: toBase64(buffer) }, bank: 'PDF' };
  }
  const statement = readStatement(buffer);
  if (statement === null) {
    return { kind: 'refused', reason: 'unreadable' };
  }
  const text = statement.text;
  const kept = { base64: toBase64(buffer), encoding: statement.encoding };
  // OFX is read on the server; here it is only recognised by its header, as banks are.
  const bank = hintBrazilBank(text) ?? (/^OFXHEADER:|<OFX>/m.test(text.slice(0, 8192)) ? 'OFX' : null);
  if (bank) {
    return { kind: 'detected', content: text, original: kept, bank };
  }
  const lines = text.split('\n');
  // Extratos com bloco de metadados (ex.: Millennium BCP): o cabeçalho é a
  // linha com «Data lançamento» e «Montante», não a primeira do ficheiro.
  const headerIdx = lines.findIndex((l) => l.includes('Data lançamento') && l.includes('Montante'));
  const firstLine = lines[headerIdx >= 0 ? headerIdx : 0] ?? '';
  // Deteta o separador da mesma forma que o servidor, para o mapeamento
  // mostrar as colunas certas antes de enviar o que quer que seja.
  const delimiter = [';', ',', '\t', '|'].map((d) => ({ d, count: firstLine.split(d).length - 1 })).sort((a, b) => b.count - a.count)[0];

  const cols = firstLine
    .replace(/^\uFEFF/, '')
    .split(delimiter && delimiter.count > 0 ? delimiter.d : ',')
    .map((h) => h.replace(/^"|"$/g, '').trim())
    .filter(Boolean);

  if (cols.length < 2) {
    return { kind: 'refused', reason: 'noColumns' };
  }

  return {
    kind: 'mapping',
    content: text,
    original: kept,
    headers: cols,
    amountMode: headerIdx >= 0 ? 'single' : 'split',
    mapping:
      headerIdx >= 0
        ? {
            ...DEFAULT_MAPPING,
            date: 'Data lançamento',
            description: 'Descrição',
            amount: 'Montante',
            debit: undefined,
            credit: undefined,
            dateFormat: 'DMY',
            decimalSeparator: '.',
          }
        : {
            ...DEFAULT_MAPPING,
            date: guessColumn(cols, ['data', 'date', 'dt']) ?? '',
            description: guessColumn(cols, ['desc', 'histor', 'movimento', 'memo']) ?? '',
            debit: guessColumn(cols, ['debit', 'débito', 'debito', 'saida', 'saída']),
            credit: guessColumn(cols, ['credit', 'crédito', 'credito', 'entrada']),
            amount: guessColumn(cols, ['valor', 'amount', 'montante', 'importe']),
          },
  };
}
