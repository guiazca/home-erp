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

/** Uma regra violada: código do catálogo (ADR-0036) e valores para os seus campos. */
export interface AssetRuleIssue {
  code: string;
  params?: Record<string, string | number>;
}

/** Devolve a lista de regras violadas (vazia = válido). */
export function validateAssetFields(f: AssetFields): AssetRuleIssue[] {
  const errors: AssetRuleIssue[] = [];
  const code = f.code?.trim();
  if (LISTED_CLASSES.includes(f.assetClass)) {
    if (!code) errors.push({ code: 'INVESTMENT_CODE_REQUIRED_LISTED' });
    else if (!TICKER.test(code.toUpperCase())) errors.push({ code: 'INVESTMENT_CODE_FORMAT' });
  } else if (code && code.length > 40) {
    errors.push({ code: 'INVESTMENT_CODE_TOO_LONG' });
  }

  if (!FIXED_INCOME_CLASSES.includes(f.assetClass)) {
    const notApplicable = [
      [f.issuer, 'INVESTMENT_FIELD_ISSUER_NOT_APPLICABLE'],
      [f.maturityDate, 'INVESTMENT_FIELD_MATURITY_NOT_APPLICABLE'],
      [f.indexer, 'INVESTMENT_FIELD_INDEXER_NOT_APPLICABLE'],
      [f.rateNote, 'INVESTMENT_FIELD_RATE_NOTE_NOT_APPLICABLE'],
    ] as const;
    for (const [value, issue] of notApplicable) {
      if (value) errors.push({ code: issue });
    }
  }
  return errors;
}

/** Ticker em maiúsculas; renda fixa/outros: texto aparado. */
export function normalizeCode(assetClass: InvestmentAssetClass, code?: string | null): string | null {
  const trimmed = code?.trim();
  if (!trimmed) return null;
  return LISTED_CLASSES.includes(assetClass) ? trimmed.toUpperCase() : trimmed;
}
