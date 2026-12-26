import { describe, expect, it } from 'vitest';
import { expiringBalanceCopy, remainingByValidity, summarizeValidity, validityOfBalance } from './benefit-expiry';

const TODAY = '2026-12-19';

describe('summarizeValidity', () => {
  it('keeps balances without a registered validity apart and unchanged', () => {
    const report = summarizeValidity([{ amount: '100.00', validUntil: null }], TODAY, 30);
    expect(report.withoutValidity).toBe('100');
    expect(report.scheduled).toEqual([]);
    expect(report.expired).toBe('0');
    expect(report.alert).toBe(false);
  });

  it('shows the amount that expires and when, grouped by date', () => {
    const report = summarizeValidity(
      [
        { amount: '40.50', validUntil: '2027-03-01' },
        { amount: '10.00', validUntil: '2027-03-01' },
        { amount: '25.00', validUntil: '2027-06-30' },
      ],
      TODAY,
      30,
    );
    expect(report.scheduled).toEqual([
      { validUntil: '2027-03-01', amount: '50.5' },
      { validUntil: '2027-06-30', amount: '25' },
    ]);
  });

  it('alerts when a balance expires within the configured window', () => {
    // Hoje 19/12; janela de 30 dias chega a 18/01.
    const report = summarizeValidity([{ amount: '30.00', validUntil: '2027-01-18' }], TODAY, 30);
    expect(report.alert).toBe(true);
    expect(report.expiringSoon).toEqual([{ validUntil: '2027-01-18', amount: '30' }]);
  });

  it('does not alert one day beyond the window', () => {
    const report = summarizeValidity([{ amount: '30.00', validUntil: '2027-01-19' }], TODAY, 30);
    expect(report.alert).toBe(false);
    expect(report.expiringSoon).toEqual([]);
    expect(report.scheduled).toEqual([{ validUntil: '2027-01-19', amount: '30' }]);
  });

  it('treats the expiry day itself as still valid, and the day after as expired', () => {
    const onDay = summarizeValidity([{ amount: '5.00', validUntil: TODAY }], TODAY, 0);
    expect(onDay.expired).toBe('0');
    expect(onDay.alert).toBe(true);

    const dayAfter = summarizeValidity([{ amount: '5.00', validUntil: '2026-12-18' }], TODAY, 0);
    expect(dayAfter.expired).toBe('5');
    expect(dayAfter.scheduled).toEqual([]);
    expect(dayAfter.alert).toBe(false);
  });

  it('does not depend on the time zone: dates are civil dates compared as text', () => {
    const report = summarizeValidity([{ amount: '1.00', validUntil: '2026-12-31' }], '2026-12-31', 0);
    expect(report.expired).toBe('0');
    expect(report.alert).toBe(true);
  });

  it('uses exact decimal arithmetic for sums (no floating point drift)', () => {
    const report = summarizeValidity(
      [
        { amount: '0.10', validUntil: null },
        { amount: '0.20', validUntil: null },
      ],
      TODAY,
      30,
    );
    expect(report.withoutValidity).toBe('0.3');
  });

  it('rejects a malformed date', () => {
    expect(() => summarizeValidity([{ amount: '1', validUntil: '19/12/2026' }], TODAY, 30)).toThrow(/data/i);
  });

  it('rejects a negative or non-numeric amount', () => {
    expect(() => summarizeValidity([{ amount: '-1', validUntil: null }], TODAY, 30)).toThrow(/valor/i);
    expect(() => summarizeValidity([{ amount: 'abc', validUntil: null }], TODAY, 30)).toThrow();
  });

  it('rejects a negative or fractional alert window', () => {
    expect(() => summarizeValidity([], TODAY, -1)).toThrow();
    expect(() => summarizeValidity([], TODAY, 1.5)).toThrow();
  });
});

describe('remainingByValidity', () => {
  it('consumes the balance expiring soonest first, so alerts see what is really left', () => {
    const remaining = remainingByValidity(
      [
        { amount: '50.00', validUntil: '2027-06-30' },
        { amount: '30.00', validUntil: '2027-01-10' },
      ],
      '40.00',
    );
    expect(remaining).toEqual([
      { amount: '0', validUntil: '2027-01-10' },
      { amount: '40', validUntil: '2027-06-30' },
    ]);
  });

  it('consumes buckets without a validity last, after the dated ones', () => {
    const remaining = remainingByValidity(
      [
        { amount: '20.00', validUntil: null },
        { amount: '10.00', validUntil: '2027-01-10' },
      ],
      '15.00',
    );
    expect(remaining).toEqual([
      { amount: '0', validUntil: '2027-01-10' },
      { amount: '15', validUntil: null },
    ]);
  });

  it('rejects spending that exceeds the loads', () => {
    expect(() => remainingByValidity([{ amount: '10.00', validUntil: null }], '11.00')).toThrow(/saldo/i);
  });

  it('feeds summarizeValidity with the true remainder', () => {
    const remaining = remainingByValidity(
      [
        { amount: '50.00', validUntil: '2027-06-30' },
        { amount: '30.00', validUntil: '2027-01-10' },
      ],
      '40.00',
    );
    const report = summarizeValidity(remaining, TODAY, 30);
    expect(report.scheduled).toEqual([{ validUntil: '2027-06-30', amount: '40' }]);
    expect(report.alert).toBe(false);
  });
});

describe('validityOfBalance', () => {
  it('a card that owes money, with a negative opening balance and no loads, shows nothing to expire (FIN-003)', () => {
    const report = validityOfBalance([], '-13.00', TODAY, 30, '-10.00');
    expect(report.scheduled).toEqual([]);
    expect(report.withoutValidity).toBe('0');
  });

  it('a negative adjustment does not show more value than the card holds (FIN-003)', () => {
    // 100 loaded, -10 adjusted, 10 spent: 80 is left, not 90.
    const report = validityOfBalance([{ amount: '100.00', validUntil: '2027-06-30' }], '80.00', TODAY, 30, '-10.00');
    expect(report.scheduled.map((b) => b.amount)).toEqual(['80']);
  });

  it('splits the card balance by the loads that still exist', () => {
    // Carregou 50 até 30/06 e 30 até 10/01; gastou 40. Sobra 40 no lote de 30/06.
    const report = validityOfBalance(
      [
        { amount: '50.00', validUntil: '2027-06-30' },
        { amount: '30.00', validUntil: '2027-01-10' },
      ],
      '40.00',
      TODAY,
      30,
    );
    expect(report.scheduled).toEqual([{ validUntil: '2027-06-30', amount: '40' }]);
    expect(report.alert).toBe(false);
  });

  it('keeps a balance with no registered validity apart from dated loads', () => {
    const report = validityOfBalance([{ amount: '100.00', validUntil: null }], '100.00', TODAY, 30);
    expect(report.withoutValidity).toBe('100');
    expect(report.scheduled).toEqual([]);
  });

  it('counts value that is not a load (opening balance, adjustment) as having no validity', () => {
    // Saldo 25 com um carregamento de 10 datado: 15 vêm de outro lado, sem validade.
    const report = validityOfBalance([{ amount: '10.00', validUntil: '2027-01-10' }], '25.00', TODAY, 30);
    expect(report.scheduled).toEqual([{ validUntil: '2027-01-10', amount: '10' }]);
    expect(report.withoutValidity).toBe('15');
  });

  it('spends the dated loads before the value with no validity, as ADR-0039 §3 says (senior review, 01b FIN-40)', () => {
    // Saldo inicial 100 sem validade, carregamento de 50 até 2027-01-10, compras de 100: sobram 50 sem validade.
    const report = validityOfBalance([{ amount: '50.00', validUntil: '2027-01-10' }], '50.00', TODAY, 30, '100.00');
    expect(report.scheduled).toEqual([]);
    expect(report.withoutValidity).toBe('50');
  });

  it('never fails on a negative balance; nothing is shown as expiring', () => {
    const report = validityOfBalance([{ amount: '10.00', validUntil: '2027-01-10' }], '-5.00', TODAY, 30);
    expect(report.scheduled).toEqual([]);
    expect(report.expired).toBe('0');
  });
});

describe('texto do alerta de saldo a expirar', () => {
  it('escreve data e montante como o resto da aplicação (dia/mês/ano, vírgula decimal)', () => {
    const copy = expiringBalanceCopy({
      cardName: 'QA Refeicao',
      amount: '20.000000',
      currency: 'EUR',
      validUntil: '2026-12-28',
    });

    expect(copy.title).toBe('Saldo alimentação a expirar em 28/12/2026: QA Refeicao');
    expect(copy.description).toBe('Saldo de 20,00 EUR com validade até 28/12/2026. Confirme se vai ser usado.');
  });
});
