import { describe, it, expect } from 'vitest';
import { readOfx, parseOfxAmount, parseOfxDate } from './ofx-reader';
import { checkStatementFile, detectStatementFormat } from './statement-format';

// Synthetic statement: invented payees, amounts and ids. Not a real bank export.
const SGML_HEADER = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  'SECURITY:NONE',
  'ENCODING:USASCII',
  'CHARSET:1252',
  'COMPRESSION:NONE',
  'OLDFILEUID:NONE',
  'NEWFILEUID:NONE',
  '',
  '',
].join('\r\n');

const SGML_BODY = `<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>000<ACCTID>FICT-0001<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261101<DTEND>20261130
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261105120000[-3:BRT]
<TRNAMT>-12.5
<FITID>FIT-A1
<NAME>Loja Exemplo
<MEMO>Compra sintetica
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261110
<TRNAMT>1500.00
<FITID>FIT-A2
<MEMO>Transferencia sintetica
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261340
<TRNAMT>-3.00
<FITID>FIT-A3
<NAME>Data impossivel
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261112
<TRNAMT>-4,50
<FITID>FIT-A4
<NAME>Virgula decimal
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261113
<TRNAMT>-7.001
<FITID>FIT-A5
<NAME>Tres casas
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261114
<TRNAMT>-9.00
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>
`;

const SGML_FILE = SGML_HEADER + SGML_BODY;

const XML_FILE = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="202" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>eur</CURDEF>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20261201</DTPOSTED>
<TRNAMT>-20.00</TRNAMT>
<FITID>XML-1</FITID>
<NAME>Padaria Sintetica</NAME>
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

function linesOf(text: string) {
  const result = readOfx(text);
  if (!result.ok) throw new Error(result.code);
  return result.statement.lines;
}

/** The transaction at a 0-based position; fails the test if the fixture lacks it. */
function lineAt(text: string, position: number) {
  const line = linesOf(text)[position];
  if (!line) throw new Error(`no transaction at ${position}`);
  return line;
}

describe('readOfx', () => {
  it('reads an SGML statement with unclosed leaf tags and keeps amounts as decimal strings', () => {
    const result = readOfx(SGML_FILE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.statement.currency).toBe('BRL');
    expect(result.statement.accountId).toBe('FICT-0001');

    const first = lineAt(SGML_FILE, 0);
    expect(first).toEqual({
      index: 1,
      date: '2026-11-05',
      amount: '-12.50',
      description: 'Loja Exemplo',
      externalId: 'FIT-A1',
      problems: [],
    });
    // No NAME: the memo is the only description the bank gave.
    const second = lineAt(SGML_FILE, 1);
    expect(second.description).toBe('Transferencia sintetica');
    expect(second.amount).toBe('1500.00');
    expect(second.date).toBe('2026-11-10');
  });

  it('keeps a line with an impossible date as a review exception, with no date inferred', () => {
    const line = lineAt(SGML_FILE, 2);
    expect(line.date).toBeNull();
    expect(line.problems).toContain('IMPORT_OFX_DATE_UNREADABLE');
  });

  it('refuses a comma decimal, more than two places and a missing amount instead of rounding them', () => {
    expect(lineAt(SGML_FILE, 3).amount).toBeNull();
    expect(lineAt(SGML_FILE, 3).problems).toContain('IMPORT_OFX_AMOUNT_UNREADABLE');
    expect(lineAt(SGML_FILE, 4).amount).toBeNull();
    expect(lineAt(SGML_FILE, 4).problems).toContain('IMPORT_OFX_AMOUNT_UNREADABLE');
    expect(lineAt(SGML_FILE, 5).amount).toBe('-9.00');
  });

  it('marks a transaction with neither NAME nor MEMO as an exception', () => {
    expect(lineAt(SGML_FILE, 5).description).toBeNull();
    expect(lineAt(SGML_FILE, 5).problems).toContain('IMPORT_LINE_EMPTY_DESCRIPTION');
  });

  it('reads the XML form of OFX', () => {
    const result = readOfx(XML_FILE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.statement.currency).toBe('EUR');
    expect(result.statement.lines).toEqual([
      {
        index: 1,
        date: '2026-12-01',
        amount: '-20.00',
        description: 'Padaria Sintetica',
        externalId: 'XML-1',
        problems: [],
      },
    ]);
  });

  it('refuses a text with no transactions', () => {
    expect(readOfx(SGML_HEADER + '<OFX></OFX>')).toEqual({
      ok: false,
      code: 'IMPORT_OFX_NO_TRANSACTIONS',
    });
  });

  // IMP-R02: two statements (two accounts, or one account in two currencies) must not be merged
  // into one account. Refused as a whole, because no single account can receive them.
  it('refuses a file with more than one statement instead of merging them into one account', () => {
    const second = SGML_BODY.replace('FICT-0001', 'FICT-0002');
    const twoStatements = SGML_HEADER + SGML_BODY + '\n' + second;
    expect(readOfx(twoStatements)).toEqual({
      ok: false,
      code: 'IMPORT_OFX_MULTIPLE_STATEMENTS',
    });
  });

  it('refuses a credit-card file with a bank statement in the same text', () => {
    const card = SGML_BODY.replace('<STMTRS>', '<CCSTMTRS>').replace('</STMTTRNRS>', '</CCSTMTTRNRS>');
    expect(readOfx(SGML_HEADER + SGML_BODY + '\n' + card)).toEqual({
      ok: false,
      code: 'IMPORT_OFX_MULTIPLE_STATEMENTS',
    });
  });
});

// IMP-R10: gaps of the reader. Synthetic values only.
describe('readOfx gaps (IMP-R10)', () => {
  const body = (inner: string) =>
    `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL<BANKTRANLIST>${inner}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

  it('decodes the OFX character entities in descriptions', () => {
    const text = body('<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-1.00<FITID>E1<NAME>Ana &amp; Filhos &lt;sintetico&gt;</STMTTRN>');
    expect(lineAt(text, 0).description).toBe('Ana & Filhos <sintetico>');
  });

  it('accepts DTPOSTED with hours and minutes but no seconds (YYYYMMDDHHMM)', () => {
    const text = body('<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>202611051200<TRNAMT>-1.00<FITID>E2<NAME>Sintetico</STMTTRN>');
    const line = lineAt(text, 0);
    expect(line.date).toBe('2026-11-05');
    expect(line.problems).toEqual([]);
  });

  it('reads tags whatever the case of their letters', () => {
    const text = body('<STMTTRN><trntype>DEBIT<dtposted>20261105<trnamt>-1.00<fitid>E3<name>Sintetico minusculo</STMTTRN>');
    const line = lineAt(text, 0);
    expect(line.amount).toBe('-1.00');
    expect(line.description).toBe('Sintetico minusculo');
  });

  it('reads a movement whose own tag is in lower case', () => {
    const text = body('<stmttrn><trntype>DEBIT<dtposted>20261105<trnamt>-1.00<fitid>E4<name>Sintetico</stmttrn>');
    expect(lineAt(text, 0).amount).toBe('-1.00');
  });

  it('still refuses two statements when their tags are in lower case', () => {
    const one = '<stmtrs><STMTTRN><DTPOSTED>20261105<TRNAMT>-1.00<FITID>E5<NAME>Sintetico</STMTTRN></stmtrs>';
    expect(readOfx(`<OFX>${one}${one}</OFX>`)).toEqual({ ok: false, code: 'IMPORT_OFX_MULTIPLE_STATEMENTS' });
  });

  // A NUL or a lone surrogate cannot be stored, and a code past U+10FFFF made the reader throw: a 500, not a refusal.
  it.each(['&#0;', '&#x0;', '&#xD800;', '&#99999999;'])('leaves the impossible character reference %s as written', (entity) => {
    const text = body(`<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-1.00<FITID>E6<NAME>Cafe ${entity} Sintetico</STMTTRN>`);
    expect(lineAt(text, 0).description).toBe(`Cafe ${entity} Sintetico`);
  });
});

describe('OFX value parsers', () => {
  it('accepts only real calendar dates', () => {
    expect(parseOfxDate('20240229')).toBe('2024-02-29');
    expect(parseOfxDate('20230229')).toBeNull();
    expect(parseOfxDate('2026-12-01')).toBeNull();
    expect(parseOfxDate(null)).toBeNull();
  });

  it('accepts amounts with a dot and at most two places', () => {
    expect(parseOfxAmount('+5')).toBe('5.00');
    expect(parseOfxAmount('-0.5')).toBe('-0.50');
    expect(parseOfxAmount('1,5')).toBeNull();
    expect(parseOfxAmount('1.234')).toBeNull();
  });
});

describe('checkStatementFile', () => {
  it('accepts an OFX file whose content and extension agree', () => {
    expect(checkStatementFile('extrato.ofx', Buffer.from(SGML_FILE, 'latin1'))).toEqual({
      ok: true,
      format: 'ofx',
    });
  });

  it('refuses a CSV-named file whose content is OFX', () => {
    expect(checkStatementFile('extrato.csv', Buffer.from(SGML_FILE, 'latin1'))).toMatchObject({
      ok: false,
      code: 'IMPORT_FORMAT_MISMATCH',
      params: { declared: 'csv', detected: 'ofx' },
    });
  });

  it('refuses a PDF-named file that is not a PDF', () => {
    const csv = Buffer.from('Data;Descricao;Valor\n2026-12-01;Teste sintetico;-1,00\n', 'utf8');
    expect(checkStatementFile('extrato.pdf', csv)).toMatchObject({
      ok: false,
      code: 'IMPORT_FORMAT_MISMATCH',
      params: { declared: 'pdf', detected: 'text' },
    });
  });

  it('accepts a PDF whose signature and extension agree; its text is read afterwards', () => {
    // A PDF signature followed by bytes that are not a document: the gate only checks the type.
    const broken = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x00, 0xff, 0x00, 0x13]);
    expect(detectStatementFormat(broken)).toBe('pdf');
    expect(checkStatementFile('extrato.pdf', broken)).toEqual({ ok: true, format: 'pdf' });
  });

  it('refuses binary content with no known format', () => {
    const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x0d]);
    expect(checkStatementFile('imagem.csv', binary)).toEqual({
      ok: false,
      code: 'IMPORT_FORMAT_UNRECOGNISED',
    });
  });

  it('refuses a file with a fake OFX extension that holds plain text', () => {
    const text = Buffer.from('apenas texto sintetico\n', 'utf8');
    expect(checkStatementFile('falso.ofx', text)).toMatchObject({
      ok: false,
      code: 'IMPORT_FORMAT_MISMATCH',
      params: { declared: 'ofx', detected: 'text' },
    });
  });
});
