import { describe, it, expect } from 'vitest';
import { normalizeRows, parseCsv } from './csv-parser';
import { brazilWarnings, detectBrazilStatement } from './brazil-banks';

// Entirely synthetic fixtures.
const BB = [
  'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
  '01/10/2026,Saldo Anterior,,0,"1.000,00",',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-1.234,56",Saída',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,112,"-1.234,56",Saída',
  '03/10/2026,Depósito,SALARIO FICTICIO,0,"2.500,00",Entrada',
  '03/10/2026,Saldo do dia,,0,"2.265,44",',
  '03/10/2026,S A L D O,,0,"2.265,44",',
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
  const s = detectBrazilStatement(parseCsv(content))!;
  return { s, records: normalizeRows(s.rows, s.mapping, 'acc', 'BRL') };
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
    expect(detectBrazilStatement(parseCsv('a,b\n1,2'))).toBeNull();
  });

  it('warns when the account is not in BRL', () => {
    const { s } = run(BB);
    expect(brazilWarnings(s, 'EUR')).toHaveLength(1);
    expect(brazilWarnings(s, 'BRL')).toEqual([]);
  });
});
