import { describe, expect, it } from 'vitest';
import { guess, headerColumns, NO_DECLARATION } from './benefit-import-model';

describe('headerColumns: names of a CSV header, whichever delimiter the bank used', () => {
  it('has no columns in an empty file, and reads the first line only', () => {
    expect(headerColumns('')).toEqual([]);
    expect(headerColumns('Data;Valor\n15/08/2026;-1,00')).toEqual(['Data', 'Valor']);
  });

  it('splits on semicolons', () => {
    expect(headerColumns('Data;Descrição;Valor')).toEqual(['Data', 'Descrição', 'Valor']);
  });

  it('splits on commas when they are the most common delimiter', () => {
    expect(headerColumns('Date,Amount,Merchant')).toEqual(['Date', 'Amount', 'Merchant']);
  });

  it('splits on tabs', () => {
    expect(headerColumns('Data\tValor\tEstabelecimento')).toEqual(['Data', 'Valor', 'Estabelecimento']);
  });

  it('drops a byte order mark, quotes around names, and empty columns', () => {
    expect(headerColumns('\uFEFF"Data";;"Valor";')).toEqual(['Data', 'Valor']);
  });

  it('reads only the first line', () => {
    expect(headerColumns('Data;Valor\n2026-01-01;12,50')).toEqual(['Data', 'Valor']);
  });

  it('returns nothing for an empty file', () => {
    expect(headerColumns('')).toEqual([]);
  });
});

describe('NO_DECLARATION: a file starts with nothing declared', () => {
  it('declares no separate movement and no unrecorded movement by default', () => {
    expect(NO_DECLARATION).toEqual({ separateMovement: false, notRecordedMovement: false });
  });
});

describe('guess: pre-selects a mapping column and leaves it empty when none fits', () => {
  it('returns the first column the pattern accepts', () => {
    expect(guess(['Data', 'Valor (EUR)', 'Valor Saldo'], /valor/i)).toBe('Valor (EUR)');
  });

  it('returns an empty choice when no column fits', () => {
    expect(guess(['Data', 'Descrição'], /valor/i)).toBe('');
  });
});
