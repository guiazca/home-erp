import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { checkStatementFile } from './statement-format';
import { readOfx } from './ofx-reader';
import { extractPdfText, ofxToCsv, pdfTextToCsv } from './statement-rows';

// Synthetic data only: invented payees, amounts and ids.
const OFX = [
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
  '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>',
  '<CURDEF>EUR',
  '<BANKTRANLIST>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-12.50<FITID>FIT-A1<NAME>Loja Ficticia; Unidade 2</STMTTRN>',
  '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>2026XX05<TRNAMT>5.00<FITID>FIT-B2<NAME>Reembolso Ficticio</STMTTRN>',
  '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
].join('\r\n');

/** A one-page PDF with a text layer, written by hand. Synthetic. */
function pdfWithText(lines: string[]): Buffer {
  const ops = lines.map((l, i) => `BT /F1 10 Tf 20 ${130 - i * 12} Td (${l}) Tj ET`).join('\n');
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${ops.length} >> stream
${ops}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
trailer << /Root 1 0 R >>
%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

describe('OFX into importer rows', () => {
  it('writes clean transactions as CSV with ISO dates and dot decimals, quoting separators', () => {
    const statement = readOfx(OFX);
    if (!statement.ok) throw new Error('fixture must read');
    const csv = ofxToCsv(statement.statement);
    expect(csv.split('\n')[0]).toBe('date;description;amount;externalId');
    expect(csv).toContain('2026-11-05;"Loja Ficticia; Unidade 2";-12.50;FIT-A1');
  });

  it('leaves only the unreadable field empty, so the importer refuses the line and the person still sees the value', () => {
    // The date of FIT-B2 is unreadable, its amount is not (senior review, 01 IMP-R09).
    const statement = readOfx(OFX);
    if (!statement.ok) throw new Error('fixture must read');
    const lines = ofxToCsv(statement.statement).split('\n');
    expect(lines[2]).toBe(';Reembolso Ficticio;5.00;FIT-B2');
  });
});

/** A document of blank pages, which is all the page limit looks at. */
function pdfWithPages(count: number): Buffer {
  const kids = Array.from({ length: count }, (_, i) => `${i + 3} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${count} >>`,
    ...Array<string>(count).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>'),
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe('PDF text into importer rows', () => {
  it('refuses a line of blanks in time, instead of backtracking on it (senior review, 01 IMP-R11)', () => {
    // The old pattern took about 17 s on 4000 blanks; the file is untrusted input.
    const line = `2026-11-02 ${' '.repeat(4000)}x 1.00 y`;
    const started = Date.now();
    expect(() => pdfTextToCsv(line)).toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('accepts lines that are exactly a date, a description and a signed amount', () => {
    expect(pdfTextToCsv('2026-11-02 Mercado Ficticio -10.00\n2026-11-03 Salario Ficticio 100.00')).toBe(
      'date;description;amount;externalId\n2026-11-02;Mercado Ficticio;-10.00;\n2026-11-03;Salario Ficticio;100.00;',
    );
  });

  it('refuses the whole file, naming the line, when one line is not a transaction', () => {
    let refusal: unknown;
    try {
      pdfTextToCsv('Extrato ficticio\n2026-11-02 Mercado Ficticio -10.00');
    } catch (e) {
      refusal = e;
    }
    expect((refusal as BadRequestException).getResponse()).toEqual({
      messageCode: 'IMPORT_PDF_LAYOUT_UNSUPPORTED',
      messageParams: { line: 1 },
    });
  });

  it('refuses text with no transactions at all', () => {
    expect(() => pdfTextToCsv('\n  \n')).toThrow();
  });
});

describe('PDF text extraction', () => {
  it('reads the text layer of a synthetic PDF', async () => {
    const text = await extractPdfText(pdfWithText(['2026-11-02 Mercado Ficticio -10.00']));
    expect(text).toContain('2026-11-02 Mercado Ficticio -10.00');
  });

  it('refuses bytes with a PDF signature that are not a readable document', async () => {
    const broken = Buffer.from('%PDF-1.4 nada aqui');
    await expect(extractPdfText(broken)).rejects.toMatchObject({ response: { messageCode: 'IMPORT_PDF_UNREADABLE' } });
  });

  it('refuses a PDF with more pages than a statement has, before reading them (financial audit, FIN-016)', async () => {
    await expect(extractPdfText(pdfWithPages(201))).rejects.toMatchObject({ response: { messageCode: 'IMPORT_PDF_TOO_LARGE' } });
  });

  it('gates a PDF-named file by its signature', () => {
    expect(checkStatementFile('extrato.pdf', pdfWithText(['x']))).toEqual({ ok: true, format: 'pdf' });
  });
});
