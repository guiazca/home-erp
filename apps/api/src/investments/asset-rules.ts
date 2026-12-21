import type { InvestmentAssetClass } from '@prisma/client';

/**
 * Regras de cadastro por classe de ativo. Puras (sem base de dados): testáveis
 * sem PostgreSQL. Só descrevem o cadastro — não há cotação, taxa nem imposto.
 */

export const LISTED_CLASSES: readonly InvestmentAssetClass[] = ['ACAO', 'FII', 'ETF'];
/** Classes com vencimento, emissor, indexador e nota de taxa. */
export const FIXED_INCOME_CLASSES: readonly InvestmentAssetClass[] = ['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA'];

const TICKER = /^[A-Z0-9]{1,12}$/;

export interface AssetFields {
  assetClass: InvestmentAssetClass;
  code?: string | null;
  issuer?: string | null;
  maturityDate?: string | null;
  indexer?: string | null;
  rateNote?: string | null;
}

/** Devolve os códigos de mensagem dos erros (vazia = válido). Os textos vêm do catálogo. */
export function validateAssetFields(f: AssetFields): string[] {
  const errors: string[] = [];
  const code = f.code?.trim();
  if (LISTED_CLASSES.includes(f.assetClass)) {
    if (!code) errors.push('ASSET_TICKER_REQUIRED');
    else if (!TICKER.test(code.toUpperCase())) errors.push('ASSET_TICKER_INVALID');
  } else if (code && code.length > 40) {
    errors.push('ASSET_CODE_TOO_LONG');
  }

  if (!FIXED_INCOME_CLASSES.includes(f.assetClass)) {
    if (f.issuer) errors.push('ASSET_ISSUER_NOT_APPLICABLE');
    if (f.maturityDate) errors.push('ASSET_MATURITY_NOT_APPLICABLE');
    if (f.indexer) errors.push('ASSET_INDEXER_NOT_APPLICABLE');
    if (f.rateNote) errors.push('ASSET_RATE_NOTE_NOT_APPLICABLE');
  }
  return errors;
}

/** Ticker em maiúsculas; renda fixa/outros: texto aparado. */
export function normalizeCode(assetClass: InvestmentAssetClass, code?: string | null): string | null {
  const trimmed = code?.trim();
  if (!trimmed) return null;
  return LISTED_CLASSES.includes(assetClass) ? trimmed.toUpperCase() : trimmed;
}
