import { describe, expect, it } from 'vitest';
import { normalizeCode, validateAssetFields } from './asset-rules';

describe('validateAssetFields', () => {
  it.each(['ACAO', 'FII', 'ETF'] as const)('%s requires a ticker', (assetClass) => {
    expect(validateAssetFields({ assetClass })).toHaveLength(1);
    expect(validateAssetFields({ assetClass, code: '   ' })).toHaveLength(1);
    expect(validateAssetFields({ assetClass, code: 'PETR4' })).toEqual([]);
    expect(validateAssetFields({ assetClass, code: 'petr4' })).toEqual([]);
  });

  it('returns catalog message codes, not sentences', () => {
    expect(validateAssetFields({ assetClass: 'ACAO' })).toEqual(['ASSET_TICKER_REQUIRED']);
    expect(validateAssetFields({ assetClass: 'CDB', rateNote: 'x' })).toEqual([]);
    expect(validateAssetFields({ assetClass: 'FUNDO', issuer: 'x', rateNote: 'y' })).toEqual([
      'ASSET_ISSUER_NOT_APPLICABLE',
      'ASSET_RATE_NOTE_NOT_APPLICABLE',
    ]);
  });

  it('rejects tickers with spaces or symbols', () => {
    expect(validateAssetFields({ assetClass: 'ACAO', code: 'PETR 4' })).toHaveLength(1);
    expect(validateAssetFields({ assetClass: 'FII', code: 'MXRF-11' })).toHaveLength(1);
    expect(validateAssetFields({ assetClass: 'ETF', code: 'A'.repeat(13) })).toHaveLength(1);
  });

  it('allows fixed-income fields only on fixed income and Tesouro Direto', () => {
    for (const assetClass of ['CDB', 'LCI', 'LCA', 'TESOURO_DIRETO'] as const) {
      expect(validateAssetFields({ assetClass, issuer: 'Banco Ficticio', maturityDate: '2030-01-01', indexer: 'CDI', rateNote: '100% do CDI' })).toEqual([]);
    }
    for (const assetClass of ['ACAO', 'FII', 'ETF', 'FUNDO', 'OUTRO'] as const) {
      const base = { assetClass, code: 'ABCD4' };
      expect(validateAssetFields({ ...base, maturityDate: '2030-01-01' })).toHaveLength(1);
      expect(validateAssetFields({ ...base, indexer: 'CDI' })).toHaveLength(1);
    }
  });

  it('does not require a code for fixed income, funds or other', () => {
    for (const assetClass of ['CDB', 'LCI', 'LCA', 'TESOURO_DIRETO', 'FUNDO', 'OUTRO'] as const) {
      expect(validateAssetFields({ assetClass })).toEqual([]);
    }
  });
});

describe('normalizeCode', () => {
  it('uppercases listed tickers and trims others', () => {
    expect(normalizeCode('ACAO', ' petr4 ')).toBe('PETR4');
    expect(normalizeCode('CDB', ' Banco X 2030 ')).toBe('Banco X 2030');
    expect(normalizeCode('FII', '  ')).toBeNull();
    expect(normalizeCode('FUNDO', undefined)).toBeNull();
  });
});
