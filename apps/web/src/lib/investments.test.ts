import { describe, expect, it } from 'vitest';
import { ASSET_CLASSES, ASSET_CLASS_LABELS, hasFixedIncomeFields, requiresCode } from './investments';

describe('investment asset classes', () => {
  it('lists the nine classes in the order the form offers them', () => {
    expect(ASSET_CLASSES).toEqual(['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA', 'ACAO', 'FII', 'ETF', 'FUNDO', 'OUTRO']);
  });

  it('labels each class with the catalogue wording, read when used', () => {
    expect(ASSET_CLASS_LABELS.TESOURO_DIRETO).toBe('Tesouro Direto');
    expect(ASSET_CLASS_LABELS.ACAO).toBe('Ação');
    expect(ASSET_CLASS_LABELS.FII).toBe('FII');
    expect(ASSET_CLASS_LABELS.OUTRO).toBe('Outro');
  });
});

describe('requiresCode: a ticker is mandatory for listed assets only', () => {
  it.each(['ACAO', 'FII', 'ETF'] as const)('%s needs a code', (c) => {
    expect(requiresCode(c)).toBe(true);
  });

  it.each(['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA', 'FUNDO', 'OUTRO'] as const)('%s does not need a code', (c) => {
    expect(requiresCode(c)).toBe(false);
  });
});

describe('hasFixedIncomeFields: maturity, issuer, index and fee note exist for fixed income only', () => {
  it.each(['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA'] as const)('%s has the fixed-income fields', (c) => {
    expect(hasFixedIncomeFields(c)).toBe(true);
  });

  it.each(['ACAO', 'FII', 'ETF', 'FUNDO', 'OUTRO'] as const)('%s does not have them', (c) => {
    expect(hasFixedIncomeFields(c)).toBe(false);
  });
});
