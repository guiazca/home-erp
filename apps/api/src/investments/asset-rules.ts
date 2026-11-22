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

/** Devolve a lista de erros (vazia = válido). */
export function validateAssetFields(f: AssetFields): string[] {
  const errors: string[] = [];
  const code = f.code?.trim();
  if (LISTED_CLASSES.includes(f.assetClass)) {
    if (!code) errors.push('Ações, FIIs e ETFs exigem o código (ticker).');
    else if (!TICKER.test(code.toUpperCase())) errors.push('O código só admite letras e números (até 12 caracteres), sem espaços.');
  } else if (code && code.length > 40) {
    errors.push('O código tem no máximo 40 caracteres.');
  }

  if (!FIXED_INCOME_CLASSES.includes(f.assetClass)) {
    for (const [label, value] of [
      ['emissor', f.issuer],
      ['vencimento', f.maturityDate],
      ['indexador', f.indexer],
      ['nota de taxa', f.rateNote],
    ] as const) {
      if (value) errors.push(`O campo ${label} só se aplica a renda fixa e Tesouro Direto.`);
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
