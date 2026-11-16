import { describe, it, expect } from 'vitest';
import { detectDelimiter, normalizeRows, parseCsv, toRows, type ColumnMapping } from './csv-parser';

// Synthetic fixtures only: invented descriptions and values, no real bank layout is assumed.
// They exercise the generic options Brazilian exports are likely to need (decimal comma,
// thousands dot, dd/mm/yyyy, accents, BRL), until real layouts are confirmed (BR1).
const SIGNED = [
  'Data;Histórico;Valor',
  '02/01/2027;Padaria Pão Quente;-1.234,56',
  '03/01/2027;Salário Fictício;R$ 5.000,00',
].join('\n');

const SPLIT = [
  'Data;Descrição;Débito;Crédito',
  '04/01/2027;Farmácia Exemplo;45,90;',
  '05/01/2027;Transferência Recebida;;1.200,00',
].join('\n');

function run(text: string, mapping: ColumnMapping) {
  const { rows } = toRows(parseCsv(text, detectDelimiter(text)));
  return normalizeRows(rows, mapping, 'acc-brl', 'BRL');
}

describe('brazilian-style CSV (synthetic)', () => {
  it('reads a signed amount column with decimal comma and thousands dot', () => {
    const out = run(SIGNED, {
      date: 'Data',
      description: 'Histórico',
      amount: 'Valor',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    });
    expect(out.map((r) => r.errors)).toEqual([[], []]);
    expect(out.map((r) => r.amount)).toEqual(['-1234.56', '5000.00']);
    expect(out[0]?.date?.toISOString().slice(0, 10)).toBe('2027-01-02');
    expect(out.every((r) => r.currency === 'BRL')).toBe(true);
  });

  it('reads separate debit and credit columns with correct signs', () => {
    const out = run(SPLIT, {
      date: 'Data',
      description: 'Descrição',
      debit: 'Débito',
      credit: 'Crédito',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    });
    expect(out.map((r) => r.errors)).toEqual([[], []]);
    expect(out.map((r) => r.amount)).toEqual(['-45.90', '1200.00']);
  });

  it('keeps BRL and EUR fingerprints distinct only through the account, never mixing amounts', () => {
    const { rows } = toRows(parseCsv(SIGNED, ";"));
    const mapping: ColumnMapping = {
      date: 'Data',
      description: 'Histórico',
      amount: 'Valor',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    };
    const brl = normalizeRows(rows, mapping, 'acc-brl', 'BRL');
    const eur = normalizeRows(rows, mapping, 'acc-eur', 'EUR');
    expect(brl[0]?.fingerprint).not.toBe(eur[0]?.fingerprint);
    expect(brl[0]?.currency).toBe('BRL');
    expect(eur[0]?.currency).toBe('EUR');
  });
});
