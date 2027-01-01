import { formatDate, formatMoney } from '../../lib/format';
import type { AlertView } from './api';

/** Every kind the platform can send today. A kind this version does not know gets a generic sentence. */
export const KNOWN_KINDS = [
  'BILL_DUE',
  'PAYMENT_NOT_RECORDED',
  'CONTRACT_NOTICE',
  'CONTRACT_END',
  'CONTRACT_LOCKIN_END',
  'CONTRACT_PROMO_END',
  'WARRANTY_END',
  'REVIEW_ITEM',
  'PRICE_TARGET',
  'PRICE_DROP',
  'GAME_FREE',
  'GAME_WISHLIST_FREE',
  'GAME_ENDING',
] as const;

/** Translates `kinds.<KIND>` from the `alerts` catalogue with the values of the alert. */
export type AlertTranslate = (key: string, options: Record<string, string>) => string;

/** The sentence of one alert, built from its kind and data so that each person reads it in their language. */
export function alertText(t: AlertTranslate, alert: AlertView): string {
  const kind = (KNOWN_KINDS as readonly string[]).includes(alert.kind) ? alert.kind : 'UNKNOWN';
  const p = alert.params;
  return t(`kinds.${kind}`, {
    name: p.name ?? '',
    title: p.title ?? '',
    date: p.date ? formatDate(p.date) : '',
    amount: p.amount && p.currency ? formatMoney(p.amount, p.currency) : '',
  });
}
