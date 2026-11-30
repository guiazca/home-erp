import { describe, it, expect } from 'vitest';
import { readCsv, toRows, normalizeRows, columnProblem } from './csv-parser';
import { detectBrazilStatement, readBrl } from './brazil-banks';

describe('File readers defects (IMP-003, 004, 017, 021, 022)', () => {
  describe('IMP-003: inch marks (") in unquoted text should not cause silent row drops', () => {
    it('evidence: TV 55" and MONITOR 27" should preserve all 4 rows', () => {
      // From QA script: inch marks inside unquoted descriptions cause row loss
      // Expected: 4 movements, but actual: less than 4 with no error reported
      const csv = `date;amount;description
2026-10-01;-10.00;TV 55" EXEMPLO
2026-10-02;-20.00;BB EXEMPLO
2026-10-03;-30.00;MONITOR 27" EXEMPLO
2026-10-04;-40.00;DD EXEMPLO`;

      const records = readCsv(csv, ';');
      // Header is first record
      const dataRecords = records.slice(1).filter(r => !r.error);

      // BUG: Should have all 4 data rows, NOT less than 4
      // The bug is that rows with " are silently dropped
      expect(dataRecords.length).toBe(4);
    });
  });

  describe('IMP-004: Bradesco should not silently discard lines after "Total"', () => {
    it('warns when statement ends abruptly at "Total"', () => {
      // Bradesco format where Total ends the table and has remaining data
      const csv = `Data;Histórico;Doc;Crédito;Débito;Saldo
01/01/2026;Purchase 1;;100;;900
02/01/2026;Deposit 1;A001;;50;950
Total;;;;;
16/01/2026;Purchase After Total;X001;;200;750`;

      const records = readCsv(csv, ';');
      const statement = detectBrazilStatement(records);

      expect(statement).toBeDefined();

      if (statement) {
        // Should have a warning about the line after "Total"
        const warningAboutDataAfterTotal = statement.balanceWarnings.find(
          (warning) => warning.includes('depois') || warning.includes('fim') || warning.includes('Total')
        );

        expect(warningAboutDataAfterTotal).toBeDefined();
      }
    });
  });

  describe('IMP-017: original row should preserve all bank columns', () => {
    it('preserves original Bradesco columns in source data', () => {
      const csv = `Data;Histórico;Doc;Crédito;Débito;Saldo
01/01/2026;Purchase;DOC001;;100;900
02/01/2026;Deposit;A001;50;;950`;

      const records = readCsv(csv, ';');
      const statement = detectBrazilStatement(records);

      if (statement) {
        const row = statement.rows[0];

        // source.headers should have original bank columns
        expect(row.source?.headers).toContain('Data');
        expect(row.source?.headers).toContain('Histórico');
        expect(row.source?.headers).toContain('Doc');
        expect(row.source?.headers).toContain('Crédito');
        expect(row.source?.headers).toContain('Débito');
        expect(row.source?.headers).toContain('Saldo');

        // source.cells should have original values
        expect(row.source?.cells).toContain('DOC001');
        expect(row.source?.cells).toContain('100');
      }
    });
  });

  describe('IMP-021: accented characters should not be corrupted in Windows-1252', () => {
    it('preserves accents in descriptions from Windows-1252 sources', () => {
      // Simulating Windows-1252 encoded text with common accents
      const csv = `data,desc,valor
01/01/2026,Pagamento açúcar,100
01/01/2026,Compra pão,50
01/01/2026,Café expresso,25`;

      const records = readCsv(csv, ',');
      const rows = toRows(records);

      expect(rows.rows).toHaveLength(3);

      // Original text should be preserved
      expect(rows.rows[0]?.raw.desc).toContain('açúcar');
      expect(rows.rows[1]?.raw.desc).toContain('pão');
      expect(rows.rows[2]?.raw.desc).toContain('Café');
    });

    it('source text preserves original encoding for benefits import', () => {
      const csv = `data,desc,valor
01/01/2026,Benefício educação,500
02/01/2026,Renda mãe,1000`;

      const records = readCsv(csv, ',');
      const rows = toRows(records);

      // Check source preservation
      expect(rows.rows[0]?.source?.text).toContain('educação');
      expect(rows.rows[1]?.source?.text).toContain('mãe');
    });
  });

  describe('IMP-022: empty optional columns should not cause 400 errors', () => {
    it('accepts empty optional columns in debit/credit format', () => {
      const csv = `data,desc,debit,credit,saldo
01/01/2026,Purchase,,100,900
01/01/2026,Deposit,50,,950`;

      const records = readCsv(csv, ',');
      const rows = toRows(records);

      expect(rows.rows).toHaveLength(2);
      expect(rows.rows[0]?.raw.debit).toBe('');
      expect(rows.rows[0]?.raw.credit).toBe('100');
      expect(rows.rows[1]?.raw.debit).toBe('50');
      expect(rows.rows[1]?.raw.credit).toBe('');
    });

    it('handles truly empty cells without errors', () => {
      const csv = `data,desc,amount,ref,extra
01/01/2026,Purchase,100,A001,
01/01/2026,Deposit,50,,SomeRef
01/01/2026,Transfer,75,,,`;

      const records = readCsv(csv, ',');
      const rows = toRows(records);

      // All rows should parse without refusal due to empty optional columns
      expect(rows.rows).toHaveLength(3);
      rows.rows.forEach(row => {
        expect(row.refusal).toBeUndefined();
      });
    });
  });
});
