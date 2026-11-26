/**
 * What a positive line on a credit card statement might be (decision C4-A).
 * Suggestions only: the person chooses, and a line without a choice is ignored.
 */
export type CardLineKind = 'REFUND' | 'PAYMENT';

const PAYMENT_WORDS = /\b(pagamento|pag\.?|pgto\.?|payment|debito direto|liquidacao)\b/;
const REFUND_WORDS = /\b(devolucao|reembolso|estorno|refund|reversal|anulacao)\b/;

export function suggestCardLine(description: string | null, hasMatchingPayment: boolean): { kind: CardLineKind; reason: string } | null {
  if (hasMatchingPayment) return { kind: 'PAYMENT', reason: 'Há um pagamento de fatura registado com o mesmo valor em datas próximas.' };
  const text = (description ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // A text that names both ("estorno de pagamento") says nothing reliable.
  const payment = PAYMENT_WORDS.test(text);
  const refund = REFUND_WORDS.test(text);
  if (payment === refund) return null;
  return payment
    ? { kind: 'PAYMENT', reason: 'A descrição fala em pagamento.' }
    : { kind: 'REFUND', reason: 'A descrição fala em devolução.' };
}
