import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import {
  add,
  convert,
  minorUnits,
  moneyDigits,
  moneyText,
  percentText,
  roundToCurrency,
  splitIntoInstallments,
  subtract,
  sumsToZero,
  toMoneyString,
} from './money';

describe('money', () => {
  describe('precisão decimal', () => {
    it('não sofre do erro clássico do ponto flutuante', () => {
      // 0.1 + 0.2 !== 0.3 em ponto flutuante binário.
      expect(add('0.1', '0.2').equals(new Decimal('0.3'))).toBe(true);
    });

    it('mantém exatidão ao somar muitos valores pequenos', () => {
      const cents = Array.from({ length: 1000 }, () => '0.01');
      expect(add(...cents).toFixed(2)).toBe('10.00');
    });

    it('serializa sempre com a escala de persistência', () => {
      expect(toMoneyString('12.5')).toBe('12.500000');
    });
  });

  // QA-001 TST-006 (mutation M03): the rounding rule at the exact half.
  describe('arredondamento no meio exato (half-even)', () => {
    it.each([
      ['2.005', 'EUR', '2.00'],
      ['2.015', 'EUR', '2.02'],
      ['-2.005', 'EUR', '-2.00'],
      ['2.5', 'JPY', '2'],
      ['1.0005', 'KWD', '1.000'],
    ])('%s %s -> %s', (value, currency, expected) => {
      expect(roundToCurrency(value, currency).toFixed(minorUnits(currency))).toBe(expected);
    });
  });

  describe('casas decimais por moeda', () => {
    it('assume duas casas por omissão', () => {
      expect(minorUnits('EUR')).toBe(2);
      expect(minorUnits('BRL')).toBe(2);
    });

    it('reconhece moedas sem casas decimais', () => {
      expect(minorUnits('JPY')).toBe(0);
    });

    it('reconhece moedas com três casas decimais', () => {
      expect(minorUnits('TND')).toBe(3);
    });

    it('arredonda de acordo com a moeda, não com um valor fixo', () => {
      expect(roundToCurrency('1234.567', 'EUR').toString()).toBe('1234.57');
      expect(roundToCurrency('1234.567', 'JPY').toString()).toBe('1235');
      expect(roundToCurrency('1234.5678', 'TND').toString()).toBe('1234.568');
    });
  });

  describe('splitIntoInstallments', () => {
    it('divide exatamente quando o valor é divisível', () => {
      const parts = splitIntoInstallments('6000.00', 10, 'EUR');
      expect(parts).toHaveLength(10);
      expect(parts.every((p) => p.toFixed(2) === '600.00')).toBe(true);
    });

    it('não perde cêntimos quando o valor não é divisível', () => {
      const parts = splitIntoInstallments('1000.00', 3, 'EUR');
      expect(parts.map((p) => p.toFixed(2))).toEqual(['333.33', '333.33', '333.34']);
      expect(add(...parts).toFixed(2)).toBe('1000.00');
    });

    it('coloca a diferença na última parcela', () => {
      const parts = splitIntoInstallments('100.00', 7, 'EUR');
      expect(add(...parts).toFixed(2)).toBe('100.00');
      const last = parts[parts.length - 1]!;
      expect(last.greaterThan(parts[0]!)).toBe(true);
    });

    it('funciona com moedas sem casas decimais', () => {
      const parts = splitIntoInstallments('1000', 3, 'JPY');
      expect(parts.map((p) => p.toString())).toEqual(['333', '333', '334']);
      expect(add(...parts).toString()).toBe('1000');
    });

    it('aceita uma única parcela', () => {
      const parts = splitIntoInstallments('599.99', 1, 'EUR');
      expect(parts.map((p) => p.toFixed(2))).toEqual(['599.99']);
    });

    it('rejeita contagens inválidas', () => {
      expect(() => splitIntoInstallments('100', 0, 'EUR')).toThrow();
      expect(() => splitIntoInstallments('100', -3, 'EUR')).toThrow();
      expect(() => splitIntoInstallments('100', 2.5, 'EUR')).toThrow();
    });
  });

  describe('sumsToZero — invariante da partida dobrada', () => {
    it('aceita uma transferência equilibrada', () => {
      expect(sumsToZero(['-500.00', '500.00'])).toBe(true);
    });

    it('aceita uma transação com várias linhas', () => {
      expect(sumsToZero(['-1000.00', '6180.00', '-12.00', '-68.00', '-5100.00'])).toBe(true);
    });

    it('rejeita linhas desequilibradas', () => {
      expect(sumsToZero(['-500.00', '499.99'])).toBe(false);
    });

    it('deteta desequilíbrios de um único cêntimo', () => {
      expect(sumsToZero(['-0.01', '0.02'])).toBe(false);
    });
  });

  describe('conversão de moeda', () => {
    it('converte e arredonda para a moeda de destino', () => {
      expect(convert('100.00', '0.9215', 'EUR').toFixed(2)).toBe('92.15');
    });

    it('arredonda para zero casas em JPY', () => {
      expect(convert('100.00', '157.8342', 'JPY').toString()).toBe('15783');
    });

    it('preserva precisão da taxa antes de arredondar', () => {
      // A taxa tem 12 casas; o arredondamento só acontece no fim.
      expect(convert('1000.00', '6.180123456789', 'BRL').toFixed(2)).toBe('6180.12');
    });
  });

  describe('subtração', () => {
    it('calcula diferenças exatas', () => {
      expect(subtract('47.99', '39.99').toFixed(2)).toBe('8.00');
    });
  });
});

// UI-030 (UX-A2): amounts in user-facing messages use the pt-PT decimal comma.
describe('moneyText (UI-030)', () => {
  it('formats with a decimal comma, two places and the currency', () => {
    expect(moneyText('80', 'EUR')).toBe('80,00 EUR');
    expect(moneyText('9.8', 'EUR')).toBe('9,80 EUR');
    expect(moneyText('42.300000', 'EUR')).toBe('42,30 EUR');
  });

  it('leaves out the currency when none is given', () => {
    expect(moneyText('70.000000')).toBe('70,00');
  });
});

describe('moneyText and percentText (server messages, UI-030 / one formatter)', () => {
  it('uses the currency decimals, not always two', () => {
    expect(moneyText('1.5', 'BHD')).toBe('1,500 BHD');
    expect(moneyText('1500.4', 'JPY')).toBe('1\u00a0500 JPY');
  });

  it('groups thousands with a no-break space, as the web does', () => {
    expect(moneyText('1500', 'EUR')).toBe('1\u00a0500,00 EUR');
    expect(moneyText('-1234567.8', 'EUR')).toBe('-1\u00a0234\u00a0567,80 EUR');
  });

  it('never writes a decimal point, and keeps every digit of a large amount', () => {
    expect(moneyText('12.5', 'EUR')).not.toContain('.');
    expect(moneyText('123456789012345.67', 'EUR')).toBe('123\u00a0456\u00a0789\u00a0012\u00a0345,67 EUR');
  });

  it('writes a percentage with the decimal comma and the requested decimals', () => {
    expect(percentText('12.345')).toBe('12,3');
    expect(percentText('110')).toBe('110,0');
    expect(percentText('7', 0)).toBe('7');
  });
});

describe('splitIntoInstallments refusal text (shown to the person)', () => {
  it('writes the total with the decimal comma and the currency decimals', () => {
    expect(() => splitIntoInstallments('0.02', 3, 'EUR')).toThrow(
      'Não é possível dividir 0,02 EUR em 3 parcelas: algumas ficariam a zero.',
    );
    expect(() => splitIntoInstallments('0.002', 3, 'BHD')).toThrow(
      'Não é possível dividir 0,002 BHD em 3 parcelas: algumas ficariam a zero.',
    );
  });
});

describe('moneyDigits (catalog parameters: the digits, the currency code is the text\'s own)', () => {
  it('writes the amount with the currency decimals and no code', () => {
    expect(moneyDigits('1500', 'EUR')).toBe('1\u00a0500,00');
    expect(moneyDigits('1.5', 'BHD')).toBe('1,500');
    expect(moneyDigits('-12.5', 'EUR')).toBe('-12,50');
  });
});

