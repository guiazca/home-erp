import { describe, it, expect } from 'vitest';
import { normalizeRows, readCsv } from './csv-parser';
import { refusalMessage } from '../http/error-catalog';
import { brazilWarnings, brlToCents, checkBalances, detectBrazilStatement } from './brazil-banks';
import { reasonText } from './reason';

// Entirely synthetic fixtures.
const BB = [
  'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
  '01/10/2026,Saldo Anterior,,0,"1.000,00",',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-1.234,56",Saída',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,112,"-1.234,56",Saída',
  '03/10/2026,Depósito,SALARIO FICTICIO,0,"2.500,00",Entrada',
  '03/10/2026,Saldo do dia,,0,"1.030,88",',
  '03/10/2026,S A L D O,,0,"1.030,88",',
].join('\n');

const BRADESCO = [
  'Extrato de: Ag: 0000 | Conta: 0000000-0',
  ';;;;;',
  'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)',
  '02/10/2026;COMPRA EXEMPLO;123;;45,90;1.000,00',
  '05/10/2026;SALARIO FICTICIO;456;3.000,00;;4.000,00',
  ';;;;;',
  'Total;;;3.000,00;45,90;',
  'Os dados acima têm como base o processamento',
  'Lançamentos periódicos',
  'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)',
  'Não há lançamentos disponíveis',
].join('\n');

function run(content: string) {
  const s = detectBrazilStatement(readCsv(content))!;
  return { s, records: normalizeRows(s.rows, s.mapping, 'acc', 'BRL') };
}

function refusalSync(call: () => unknown): string {
  try {
    call();
  } catch (e) {
    return refusalMessage(e as { message: string; getResponse?: () => unknown });
  }
  throw new Error('expected a refusal');
}

describe('brazil-banks', () => {
  it('parses Banco do Brasil, skipping balance lines', () => {
    const { s, records } = run(BB);
    expect(s.bank).toBe('BANCO_DO_BRASIL');
    expect(records.map((r) => r.amount)).toEqual(['-1234.56', '-1234.56', '2500.00']);
    expect(records.every((r) => r.errors.length === 0)).toBe(true);
    expect(records[0]!.date?.toISOString().slice(0, 10)).toBe('2026-10-02');
  });

  it('does not treat repeated transfers with different references as duplicates', () => {
    const { records } = run(BB);
    expect(records[0]!.fingerprint).not.toBe(records[1]!.fingerprint);
  });

  it('parses Bradesco debits as negative and ignores footer sections', () => {
    const { s, records } = run(BRADESCO);
    expect(s.bank).toBe('BRADESCO');
    expect(records.map((r) => r.amount)).toEqual(['-45.90', '3000.00']);
    expect(records.every((r) => r.errors.length === 0)).toBe(true);
  });

  it('returns null for unknown layouts', () => {
    expect(detectBrazilStatement(readCsv('a,b\n1,2'))).toBeNull();
  });

  it('warns when the account is not in BRL', () => {
    const { s } = run(BB);
    expect(brazilWarnings(s, 'EUR')).toHaveLength(1);
    expect(brazilWarnings(s, 'BRL')).toEqual([]);
  });

  it('validates Banco do Brasil balances (opening + movements = closing)', () => {
    const { s } = run(BB);
    expect(s.balanceWarnings).toEqual([]);
    const wrong = BB.replace('S A L D O,,0,"1.030,88"', 'S A L D O,,0,"1.030,89"').replace(
      'Saldo do dia,,0,"1.030,88"',
      'Saldo do dia,,0,"1.030,89"',
    );
    const warnings = brazilWarnings(run(wrong).s, 'BRL');
    expect(warnings).toHaveLength(1);
    expect(reasonText(warnings[0]!)).toContain('diferença 0,01');
  });

  it('validates Bradesco running balances and flags a missing movement', () => {
    expect(run(BRADESCO).s.balanceWarnings).toEqual([]);
    const missing = BRADESCO.replace('02/10/2026;COMPRA EXEMPLO;123;;45,90;1.000,00\n', '');
    // Without the first row there is a single balance: nothing to compare.
    expect(run(missing).s.balanceWarnings).toEqual([]);
    const wrong = BRADESCO.replace('4.000,00', '4.100,00');
    expect(reasonText(run(wrong).s.balanceWarnings[0]!)).toContain('diferença 100,00');
  });

  it('uses Bradesco opening-balance rows as anchors without importing them', () => {
    const text = [
      'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)',
      '01/10/2026;SALDO ANTERIOR;;;;500,00',
      '02/10/2026;TARIFA EXEMPLO;1;;10,00;',
      '03/10/2026;RENDIMENTO EXEMPLO;2;0,50;;490,50',
    ].join('\n');
    const { s, records } = run(text);
    expect(records).toHaveLength(2);
    expect(s.balanceWarnings).toEqual([]);
  });

  it('detects Bradesco and BB headers despite replacement characters', () => {
    const bradesco = BRADESCO.replace('Histórico', 'Hist\uFFFDrico')
      .replace('Crédito', 'Cr\uFFFDdito')
      .replace('Débito', 'D\uFFFDbito');
    expect(detectBrazilStatement(readCsv(bradesco))?.bank).toBe('BRADESCO');
    const bb = BB.replace('Lançamento', 'Lan\uFFFDamento').replace('Saída', 'Sa\uFFFDda');
    const { s, records } = run(bb);
    expect(s.bank).toBe('BANCO_DO_BRASIL');
    expect(records.map((r) => r.amount)).toEqual(['-1234.56', '-1234.56', '2500.00']);
  });

  it('keeps unsigned BB amounts negative for Saída (tarifa, TED) and positive for rendimentos', () => {
    const text = [
      'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
      '02/10/2026,Tarifa Pacote de Serviços,,9,"39,90",Saída',
      '02/10/2026,TED Enviada,FULANO EXEMPLO,10,"1.000,00",Saída',
      '03/10/2026,BB Rende Fácil,Rendimentos,0,"0,12",Entrada',
    ].join('\n');
    expect(run(text).records.map((r) => r.amount)).toEqual(['-39.90', '-1000.00', '0.12']);
  });

  it('never imports totals, footers or balance rows as movements', () => {
    const { records } = run(BRADESCO);
    expect(records).toHaveLength(2);
    expect(run(BB).records).toHaveLength(3);
  });

  it('parses BRL cents and balance edge cases', () => {
    expect(brlToCents('1.234,56')).toBe(123456n);
    expect(brlToCents('-0,5')).toBe(-50n);
    expect(brlToCents('(10,00)')).toBe(-1000n);
    expect(brlToCents('10,00 D')).toBe(-1000n);
    expect(brlToCents('R$ 3,00')).toBe(300n);
    expect(brlToCents('abc')).toBeNull();
    expect(checkBalances([{ kind: 'balance', cents: 1n, line: 1 }])).toEqual([]);
  });

  it('refuses contradictory D/C suffixes (IMP-007)', () => {
    // D (debit) means negative, C (credit) means positive.
    // If the amount is already negative and has C, it contradicts.
    expect(brlToCents('-60,00 C')).toBeNull(); // Contradicts: negative with credit marker
    expect(brlToCents('+60,00 D')).toBeNull(); // Contradicts: positive with debit marker
  });

  it('refuses values with invalid characters (IMP-006)', () => {
    // Values with characters that cannot be part of a valid BRL amount
    expect(brlToCents('12abc50')).toBeNull();
    expect(brlToCents('1.5e3,00')).toBeNull();
    // Value that becomes empty after stripping non-valid characters
    expect(brlToCents('D C')).toBeNull();
  });
});

describe('hostile Brazilian header', () => {
  it('refuses a header wider than the column limit before reading any row', () => {
    const header = `Data;Lancamento;Detalhes;Documento;Valor;Tipo${';x'.repeat(100_000)}`;
    const records = readCsv(`${header}\n${'x\n'.repeat(500)}`);
    const started = Date.now();
    expect(refusalSync(() => detectBrazilStatement(records))).toMatch(/máximo são 200 colunas/);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
