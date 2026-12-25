import { describe, expect, it } from 'vitest';
import { errorText } from '../../shared/error-catalog';

/**
 * Texts the finance module stores or shows as data (descriptions, audit reasons,
 * review titles). They live in the pt-PT catalog; these expectations pin the wording
 * that was written before, so moving them there does not change what is stored.
 */
describe('finance texts in the pt-PT catalog', () => {
  it.each([
    ['TRANSACTION_CARD_PAYMENT_DESCRIPTION', { cardName: 'Visa' }, 'Pagamento de fatura — Visa'],
    ['BENEFIT_TOP_UP_DESCRIPTION', { cardName: 'Refeição' }, 'Carregamento — Refeição'],
    ['BENEFIT_REFUND_DESCRIPTION', { originalDescription: 'Almoço' }, 'Estorno — Almoço'],
    ['BENEFIT_LABEL_AMOUNT', {}, 'O montante'],
    ['BENEFIT_LABEL_OTHER_PAYMENT', {}, 'O valor pago por outro meio'],
    ['RECURRING_VARIANCE_TITLE_UP', { name: 'Luz', percent: '12' }, 'Luz subiu 12%'],
    ['RECURRING_VARIANCE_TITLE_DOWN', { name: 'Luz', percent: '12' }, 'Luz desceu 12%'],
    [
      'CARD_STATEMENT_ASSIGNMENT_CHANGE',
      {
        closingDate: '2026-12-10',
        outstandingBefore: '0,00 EUR',
        outstandingAfter: '50,00 EUR',
        creditBefore: '0,00 EUR',
        creditAfter: '0,00 EUR',
      },
      'fatura 2026-12-10: em aberto 0,00 EUR → 50,00 EUR, saldo a favor a transitar 0,00 EUR → 0,00 EUR',
    ],
  ])('%s has its pt-PT text', (code, params, expected) => {
    expect(errorText(code, params)).toBe(expected);
  });
});
