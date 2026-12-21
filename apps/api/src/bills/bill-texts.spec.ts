import { describe, expect, it } from 'vitest';
import { BillsService } from './bills.service';
import { compareDaily, type NormalizedBill } from './consumption-series';

/**
 * Pins the Portuguese text of the bill variance narrative and of the reasons a
 * consumption comparison is not concluded. The texts come from the catalog
 * (ADR-0036); these assertions check the rendered sentences.
 */

type NarrativeInput = {
  providerName: string;
  hasLines: boolean;
  totalDelta: string;
  totalDeltaPercent: string;
  consumptionEffect: string | null;
  priceEffect: string | null;
  taxEffect: string | null;
  currency: string;
  previousTotal: string;
};

// buildNarrative is private and pure: it needs no database.
const narrative = (input: NarrativeInput): string =>
  (
    Object.create(BillsService.prototype) as unknown as { buildNarrative(i: NarrativeInput): string }
  ).buildNarrative(input);

const base: NarrativeInput = {
  providerName: 'Fornecedor X',
  hasLines: true,
  totalDelta: '10',
  totalDeltaPercent: '20',
  consumptionEffect: '6',
  priceEffect: '4',
  taxEffect: null,
  currency: 'EUR',
  previousTotal: '50',
};

describe('bill variance narrative texts', () => {
  it('describes a rise and names both effects', () => {
    expect(narrative(base)).toBe(
      'A fatura de Fornecedor X subiu 10,00 EUR (20,0%) face à anterior. ' +
        'Cerca de 12,0 pontos vêm de maior consumo, e 8,0 pontos de tarifa mais alta.',
    );
  });

  it('describes a fall, a single effect and the tax contribution', () => {
    expect(
      narrative({ ...base, totalDelta: '-4', totalDeltaPercent: '-8', consumptionEffect: '0', priceEffect: '-4', taxEffect: '2' }),
    ).toBe(
      'A fatura de Fornecedor X desceu 4,00 EUR (8,0%) face à anterior. ' +
        'Cerca de -8,0 pontos de tarifa mais baixa. Impostos e taxas contribuíram com 4,0 pontos.',
    );
  });

  it('says when the total did not change', () => {
    expect(narrative({ ...base, totalDelta: '0', totalDeltaPercent: '0' })).toBe(
      'A fatura de Fornecedor X manteve-se igual à anterior.',
    );
  });

  it('says when neither consumption nor price moved', () => {
    expect(narrative({ ...base, consumptionEffect: '0', priceEffect: '0' })).toBe(
      'A fatura de Fornecedor X subiu 10,00 EUR (20,0%) face à anterior. Nem o consumo nem a tarifa mudaram.',
    );
  });

  it('gives no points when the previous total is zero', () => {
    expect(narrative({ ...base, previousTotal: '0' })).toBe(
      'A fatura de Fornecedor X subiu 10,00 EUR (20,0%) face à anterior. ' +
        'Cerca de — vêm de maior consumo, e — de tarifa mais alta.',
    );
  });

  it('says why there is no decomposition', () => {
    expect(narrative({ ...base, hasLines: false, consumptionEffect: null, priceEffect: null })).toBe(
      'A fatura de Fornecedor X subiu 10,00 EUR (20,0%) face à anterior. ' +
        'Sem decomposição: falta o detalhe das linhas em pelo menos uma das faturas.',
    );
    expect(narrative({ ...base, consumptionEffect: null, priceEffect: null })).toBe(
      'A fatura de Fornecedor X subiu 10,00 EUR (20,0%) face à anterior. ' +
        'Não é possível dizer se a causa foi o consumo ou a tarifa: a fatura não traz leituras de contador.',
    );
  });
});

describe('consumption comparison reasons', () => {
  const bill = (over: Partial<NormalizedBill>): NormalizedBill =>
    ({ id: 'b', unit: 'm3', currency: 'EUR', dailyConsumption: '1', readingKind: 'ACTUAL', ...over }) as NormalizedBill;

  it('gives the reason each comparison is not concluded', () => {
    const reason = (from: Partial<NormalizedBill>, to: Partial<NormalizedBill> = {}) =>
      compareDaily(bill(from), bill(to)).reason;

    expect(reason({}, { unit: 'kWh' })).toBe('Unidades ou moedas diferentes: não se comparam.');
    expect(reason({ dailyConsumption: null })).toBe('Sem consumo registado numa das faturas.');
    expect(reason({ readingKind: null })).toBe('Tipo de leitura desconhecido: não é possível concluir.');
    expect(reason({ readingKind: 'ESTIMATED' })).toBe(
      'Leitura estimada: não é possível concluir a variação de consumo.',
    );
  });
});
