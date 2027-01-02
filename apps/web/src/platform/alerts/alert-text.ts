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
  'MAIL_RECONNECT',
  'INVESTMENT_MATURITY',
  'VIDEO_FAILED',
  'BUDGET_LIMIT',
  'SECURITY_PASSWORD',
  'SECURITY_AI_ACCESS',
  'NEW_DEVICE',
  'JOB_GAVE_UP',
] as const;

/** Money to pay: the amount is added to the sentence, and a card statement has a sentence of its own. */
const MONEY_DUE_KINDS = ['BILL_DUE', 'PAYMENT_NOT_RECORDED'] as const;

/** Translates `kinds.<KIND>` from the `alerts` catalogue with the values of the alert. */
export type AlertTranslate = (key: string, options: Record<string, string>) => string;

/** The sentence of one alert, built from its kind and data so that each person reads it in their language. */
export function alertText(t: AlertTranslate, alert: AlertView): string {
  const kind = (KNOWN_KINDS as readonly string[]).includes(alert.kind) ? alert.kind : 'UNKNOWN';
  const p = alert.params;
  const amount = p.amount && p.currency ? formatMoney(p.amount, p.currency) : '';
  // A card statement sends the card's name instead of a name of its own, and has its own sentence.
  const ofCard = (MONEY_DUE_KINDS as readonly string[]).includes(kind) && p.card !== undefined;
  const sentence = t(ofCard ? `kinds.${kind}_CARD` : `kinds.${kind}`, {
    name: p.name ?? '',
    card: p.card ?? '',
    title: p.title ?? '',
    date: p.date ? formatDate(p.date) : '',
    amount,
  });
  // What is to pay, when the figure is known. The price kinds already say it in their sentence.
  return (MONEY_DUE_KINDS as readonly string[]).includes(kind) && amount ? `${sentence} (${amount})` : sentence;
}
