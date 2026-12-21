import i18next from '../i18n';
import { catalogRecord } from './catalog-record';
import type { InvestmentAssetClass } from './api';

/** Rótulos e quais campos cada classe usa. Só apresentação: a API valida tudo. */
const ASSET_CLASS_KEYS: InvestmentAssetClass[] = [
  'TESOURO_DIRETO',
  'CDB',
  'LCI',
  'LCA',
  'ACAO',
  'FII',
  'ETF',
  'FUNDO',
  'OUTRO',
];

export const ASSET_CLASS_LABELS: Record<InvestmentAssetClass, string> = catalogRecord(ASSET_CLASS_KEYS, (assetClass) =>
  i18next.t(`classes.${assetClass}`, { ns: 'investments' }),
);

export const ASSET_CLASSES: InvestmentAssetClass[] = [...ASSET_CLASS_KEYS];

const LISTED: InvestmentAssetClass[] = ['ACAO', 'FII', 'ETF'];
const FIXED_INCOME: InvestmentAssetClass[] = ['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA'];

/** O código (ticker) é obrigatório em ações, FIIs e ETFs. */
export const requiresCode = (c: InvestmentAssetClass) => LISTED.includes(c);
/** Vencimento, emissor, indexador e nota de taxa só existem em renda fixa e Tesouro. */
export const hasFixedIncomeFields = (c: InvestmentAssetClass) => FIXED_INCOME.includes(c);
