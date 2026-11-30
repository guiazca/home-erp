import { describe, it, expect } from 'vitest';
import { detectDelimiter, normalizeRows, readCsv, toRows } from './csv-parser';
import { MILLENNIUM_BCP_MAPPING, checkStatement, locateMillenniumTable } from './millennium-bcp';

// Entirely synthetic fixture: no real account numbers or descriptions.
const FIXTURE = [
  'Extrato de movimentos',
  'Conta:;000-000000-00',
  'Moeda:;EUR',
  'Data de:;01-10-2026',
  'Data até:;31-10-2026',
  '',
  'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo',
  '02-10-2026;02-10-2026;COMPRA LOJA EXEMPLO;-3.29;Débito;996.71',
  '05-10-2026;05-10-2026;ORDENADO FICTICIO;1500.00;Crédito;2496.71',
].join('\r\n');

describe('millennium-bcp', () => {
  it('locates the table below the metadata block', () => {
    const table = locateMillenniumTable(readCsv(FIXTURE, ';'))!;
    // Physical lines of the file: the blank line above the header counts too.
    expect(table.headerLineNumber).toBe(7);
    expect(table.metadata['Moeda']).toBe('EUR');
    expect(table.metadata['Data de']).toBe('01-10-2026');
    expect(table.cells[0]![0]).toBe('Data lançamento');
  });

  it('normalizes movements with the default mapping', () => {
    const table = locateMillenniumTable(readCsv(FIXTURE, ';'))!;
    const { rows } = toRows(table.records);
    const records = normalizeRows(rows, MILLENNIUM_BCP_MAPPING, 'acc-1', 'EUR');
    expect(records.map((r) => r.amount)).toEqual(['-3.29', '1500.00']);
    expect(records[0]!.date?.toISOString().slice(0, 10)).toBe('2026-10-02');
    expect(records[0]!.lineNumber).toBe(8);
    expect(records.every((r) => r.errors.length === 0)).toBe(true);
  });

  it('detects the delimiter despite a metadata block', () => {
    expect(detectDelimiter(FIXTURE)).toBe(';');
  });

  it('returns null for files without the Millennium header', () => {
    expect(locateMillenniumTable(readCsv('a;b\n1;2', ';'))).toBeNull();
  });

  it('accepts a consistent balance and flags a mismatch or currency', () => {
    const table = locateMillenniumTable(readCsv(FIXTURE, ';'))!;
    expect(checkStatement(table, 'EUR')).toEqual([]);
    expect(checkStatement(table, 'USD')).toHaveLength(1);
    const broken = readCsv(FIXTURE.replace('2496.71', '2400.00'), ';');
    expect(checkStatement(locateMillenniumTable(broken)!, 'EUR')).toHaveLength(1);
  });

  it.each(['Euro', '€', 'eur'])('does not report %s as another currency of a EUR account', (written) => {
    const table = locateMillenniumTable(readCsv(FIXTURE.replace('Moeda:;EUR', `Moeda:;${written}`), ';'))!;
    expect(checkStatement(table, 'EUR')).toEqual([]);
  });

  it('accepts newest-first statements', () => {
    const reversed = [
      'Moeda:;EUR',
      '',
      'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo',
      '05-10-2026;05-10-2026;B;1500.00;Crédito;2496.71',
      '02-10-2026;02-10-2026;A;-3.29;Débito;996.71',
    ].join('\n');
    expect(checkStatement(locateMillenniumTable(readCsv(reversed, ';'))!, 'EUR')).toEqual([]);
  });
});
