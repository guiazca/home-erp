import { describe, expect, it } from 'vitest';
import type { Account } from '../../../lib/api';
import { guessColumn, hintBrazilBank, isImportTarget } from './import-detection';

const account = (over: Partial<Account>) =>
  ({ id: 'a1', name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', country: null, institutionName: null, ...over }) as Account;

describe('isImportTarget: which accounts receive statements', () => {
  it('takes money accounts and credit cards', () => {
    expect(isImportTarget(account({ kind: 'ASSET', type: 'CHECKING' }))).toBe(true);
    expect(isImportTarget(account({ kind: 'LIABILITY', type: 'CREDIT_CARD' }))).toBe(true);
  });

  it('leaves out meal benefit cards, whose statements are imported elsewhere', () => {
    expect(isImportTarget(account({ kind: 'ASSET', type: 'MEAL_BENEFIT' }))).toBe(false);
  });

  it('leaves out other liabilities, such as loans', () => {
    expect(isImportTarget(account({ kind: 'LIABILITY', type: 'LOAN' }))).toBe(false);
  });
});

describe('hintBrazilBank: a presentation hint for the mapping step only', () => {
  const bbHeader = 'Data;Dependência;Histórico;Detalhes;Valor';
  const bradescoHeader = 'Data;Histórico;Crédito;Débito;Saldo';

  it('recognises the Banco do Brasil layout from its header', () => {
    expect(hintBrazilBank(bbHeader)).toBe('Banco do Brasil');
  });

  it('recognises the Bradesco layout from its header', () => {
    expect(hintBrazilBank(bradescoHeader)).toBe('Bradesco');
  });

  it('needs both the Detalhes and the Valor columns, not just one of them', () => {
    expect(hintBrazilBank('Data;Valor;Saldo')).toBeNull();
    expect(hintBrazilBank('Data;Detalhes;Saldo')).toBeNull();
  });

  it('does not guess from a comma-separated header of the same names', () => {
    expect(hintBrazilBank('Data,Histórico,Crédito')).toBeNull();
  });

  it('looks only at the first 40 lines of the file', () => {
    const pad = (n: number) => Array.from({ length: n }, () => 'linha sem cabeçalho').join('\n');
    expect(hintBrazilBank(`${pad(39)}\n${bbHeader}`)).toBe('Banco do Brasil');
    expect(hintBrazilBank(`${pad(40)}\n${bbHeader}`)).toBeNull();
  });

  it('returns null for a file that is not a known statement', () => {
    expect(hintBrazilBank('Date,Description,Amount\n2026-01-01,Café,-3.50')).toBeNull();
  });
});

describe('guessColumn: a suggestion the person confirms', () => {
  it('matches the header ignoring case, using a lower-case needle', () => {
    expect(guessColumn(['Data', 'Histórico', 'VALOR'], ['valor'])).toBe('VALOR');
  });

  it('returns the first header that matches, in file order', () => {
    expect(guessColumn(['Valor Pago', 'Valor'], ['valor'])).toBe('Valor Pago');
  });

  it('returns undefined when nothing matches', () => {
    expect(guessColumn(['Data', 'Histórico'], ['amount', 'montante'])).toBeUndefined();
  });
});
