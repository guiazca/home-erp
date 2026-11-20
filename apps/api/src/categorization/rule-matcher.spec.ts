import { describe, expect, it } from 'vitest';
import { firstMatchingRule, matchesRule, proposePattern } from './rule-matcher';

describe('matchesRule', () => {
  it('ignores case, accents and punctuation', () => {
    expect(matchesRule({ matchType: 'CONTAINS', pattern: 'continente' }, 'COMPRA CONTINENTE, LISBOA')).toBe(true);
    expect(matchesRule({ matchType: 'STARTS_WITH', pattern: 'pix enviado' }, 'Pix - Enviado LOJA 111')).toBe(true);
    expect(matchesRule({ matchType: 'EQUALS', pattern: 'netflix' }, 'PAG NETFLIX')).toBe(false);
    expect(matchesRule({ matchType: 'EQUALS', pattern: 'pag netflix' }, 'Pag  Netflix')).toBe(true);
  });

  it('never matches an empty or unknown rule', () => {
    expect(matchesRule({ matchType: 'CONTAINS', pattern: '  ' }, 'x')).toBe(false);
    expect(matchesRule({ matchType: 'REGEX', pattern: '.*' }, 'x')).toBe(false);
  });
});

describe('firstMatchingRule', () => {
  it('returns the first rule in priority order', () => {
    const rules = [
      { id: 'a', matchType: 'CONTAINS', pattern: 'super' },
      { id: 'b', matchType: 'CONTAINS', pattern: 'supermercado' },
    ];
    expect(firstMatchingRule(rules, 'SUPERMERCADO X')?.id).toBe('a');
    expect(firstMatchingRule(rules, 'farmácia')).toBeNull();
  });
});

describe('proposePattern', () => {
  it('drops document numbers and keeps the first words', () => {
    expect(proposePattern('Pix - Enviado LOJA EXEMPLO 112')).toBe('pix enviado loja');
    expect(proposePattern('COMPRA EXEMPLO 123')).toBe('compra exemplo');
  });

  it('returns null when nothing useful remains', () => {
    expect(proposePattern('123 456')).toBeNull();
    expect(proposePattern('A')).toBeNull();
  });
});
