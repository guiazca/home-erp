import type { InvestmentAssetClass } from './api';

/** Rótulos e quais campos cada classe usa. Só apresentação: a API valida tudo. */
export const ASSET_CLASS_LABELS: Record<InvestmentAssetClass, string> = {
  TESOURO_DIRETO: 'Tesouro Direto',
  CDB: 'CDB',
  LCI: 'LCI',
  LCA: 'LCA',
  ACAO: 'Ação',
  FII: 'FII',
  ETF: 'ETF',
  FUNDO: 'Fundo',
  OUTRO: 'Outro',
};

export const ASSET_CLASSES = Object.keys(ASSET_CLASS_LABELS) as InvestmentAssetClass[];

const LISTED: InvestmentAssetClass[] = ['ACAO', 'FII', 'ETF'];
const FIXED_INCOME: InvestmentAssetClass[] = ['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA'];

/** O código (ticker) é obrigatório em ações, FIIs e ETFs. */
export const requiresCode = (c: InvestmentAssetClass) => LISTED.includes(c);
/** Vencimento, emissor, indexador e nota de taxa só existem em renda fixa e Tesouro. */
export const hasFixedIncomeFields = (c: InvestmentAssetClass) => FIXED_INCOME.includes(c);
