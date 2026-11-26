import { describe, expect, it } from 'vitest';
import { suggestCardLine } from './card-lines';

describe('suggestCardLine', () => {
  it('reads the usual words, with or without accents', () => {
    expect(suggestCardLine('PAGAMENTO CARTÃO', false)?.kind).toBe('PAYMENT');
    expect(suggestCardLine('Devolução LOJA FICTICIA', false)?.kind).toBe('REFUND');
    expect(suggestCardLine('REEMBOLSO 123', false)?.kind).toBe('REFUND');
  });

  it('stays silent when the text is unknown or contradicts itself', () => {
    expect(suggestCardLine('CREDITO FICTICIO', false)).toBeNull();
    expect(suggestCardLine('ESTORNO DE PAGAMENTO', false)).toBeNull();
    expect(suggestCardLine('PAGODE BAR', false)).toBeNull();
    expect(suggestCardLine(null, false)).toBeNull();
  });

  it('prefers a payment already recorded', () => {
    expect(suggestCardLine('DEVOLUCAO', true)?.kind).toBe('PAYMENT');
  });
});
