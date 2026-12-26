import { describe, expect, it } from 'vitest';
import { formatMoney } from './format';
import {
  amountFieldText,
  compareDecimal,
  amountRule,
  installmentPreview,
  minorUnits,
  quantityRule,
  readDecimal,
  readField,
  sameDecimal,
  toApiDecimal,
  toFieldText,
} from './amount';

const read = (text: string, currency = 'EUR', signed = false) => {
  const r = readDecimal(text, amountRule(currency, signed));
  return r.ok ? r.value : null;
};

describe('reading Portuguese monetary notation (D8)', () => {
  it.each([
    ['1.234', '1234'],
    ['1.234,5', '1234.5'],
    ['1.234,56', '1234.56'],
    ['1.234.567', '1234567'],
    ['1 234,56', '1234.56'],
    ['1 234,56', '1234.56'],
    ['1 234', '1234'],
    ['1234,56', '1234.56'],
    ['12,50', '12.50'],
    ['12.50', '12.50'],
    ['0.5', '0.5'],
    ['  7 ', '7'],
    ['007', '7'],
    ['0', '0'],
  ])('«%s» is %s', (typed, expected) => {
    expect(read(typed)).toBe(expected);
  });

  it.each([
    '1,234', // three decimals in EUR: refused, never rounded
    '1,234.56', // English grouping
    '12,500', // more decimals written than the currency has
    '0.123',
    '1234.567',
    '1.23.456',
    '1.2345',
    '1 234.567,8',
    '1.234 567',
    '12,',
    ',5',
    '1e3',
    '+5',
    'abc',
    '',
    '100000000000000', // 15 integer digits
  ])('«%s» is refused in EUR', (typed) => {
    expect(read(typed)).toBeNull();
  });

  it('follows the minor unit of the currency', () => {
    expect(read('1.234', 'JPY')).toBe('1234');
    expect(read('100,5', 'JPY')).toBeNull();
    expect(read('1,234', 'KWD')).toBe('1.234');
    expect(read('1.234,500', 'KWD')).toBe('1234.500');
    // Either reading is plausible with three decimals: refused with an explanation.
    expect(read('1.234', 'KWD')).toBeNull();
  });

  it('accepts a minus only where asked, and never produces minus zero', () => {
    expect(read('-5,00')).toBeNull();
    expect(read('-1.234,56', 'EUR', true)).toBe('-1234.56');
    expect(read('-0,00', 'EUR', true)).toBe('0.00');
  });

  it('reads quantities with up to six decimals', () => {
    const q = (t: string) => {
      const r = readDecimal(t, quantityRule());
      return r.ok ? r.value : null;
    };
    expect(q('2.500')).toBe('2500');
    expect(q('2,5')).toBe('2.5');
    expect(q('0.123456')).toBe('0.123456');
    expect(q('0,1234567')).toBeNull();
  });

  it('says when thousands separators were read', () => {
    expect(readDecimal('1.234', amountRule('EUR'))).toMatchObject({ grouped: true });
    expect(readDecimal('12.50', amountRule('EUR'))).toMatchObject({ grouped: false });
  });
});

// ISO 4217, written out here: the API keeps the same list in shared/money.ts.
describe('decimals per currency', () => {
  it.each([
    [0, 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'],
    [3, 'BHD IQD JOD KWD LYD OMR TND'],
    [4, 'CLF UYW'],
    [2, 'EUR BRL USD GBP CHF HUF'],
  ])('%i for %s', (places, codes) => {
    for (const code of codes.split(' ')) expect([code, minorUnits(code)]).toEqual([code, places]);
  });

  it('asks, with three or four decimals, instead of guessing what «1.234» is', () => {
    for (const currency of ['KWD', 'LYD', 'CLF']) expect(read('1.234', currency)).toBeNull();
    expect(read('1,234', 'LYD')).toBe('1.234');
  });

  it('formats with the decimals of the currency', () => {
    expect(formatMoney('1.500000', 'LYD').replace(/[^0-9,]/g, '')).toBe('1,500');
    expect(formatMoney('1500.000000', 'XOF').replace(/[^0-9,]/g, '')).toBe('1500');
  });
});

describe('prefilling a field from a stored value', () => {
  it.each([
    ['1000.000000', 'EUR', '1000,00'],
    ['1.234000', 'EUR', '1,234'], // historical sub-cent: shown as stored
    ['-12.500000', 'EUR', '-12,50'],
    ['500.000000', 'JPY', '500'],
    ['1.500000', 'KWD', '1,500'],
  ])('%s %s is written «%s»', (stored, currency, expected) => {
    expect(amountFieldText(stored, currency)).toBe(expected);
  });

  it('reads back exactly what it wrote, for every currency and magnitude', () => {
    for (const currency of ['EUR', 'JPY', 'KWD']) {
      for (const stored of ['1.000000', '1234.000000', '1000000.000000', '99999999999999.000000']) {
        const text = amountFieldText(stored, currency);
        const r = readDecimal(text, amountRule(currency));
        expect(r.ok && sameDecimal(r.value, stored)).toBe(true);
      }
    }
  });

  it('accepts an untouched historical value, and refuses the same once changed', () => {
    const prefilled = amountFieldText('1.234000', 'EUR');
    expect(readField(prefilled, amountRule('EUR'), prefilled)).toMatchObject({ ok: true, value: '1.234' });
    expect(readField('1,235', amountRule('EUR'), prefilled)).toMatchObject({ ok: false });
  });

  it('writes nothing for an absent value', () => {
    expect(toFieldText(null, 2)).toBe('');
  });
});

describe('the installment preview', () => {
  it.each([
    ['1.234', '2', 'EUR', '617,00'],
    ['100,00', '3', 'EUR', '33,33'],
    ['0,05', '2', 'EUR', '0,03'],
    ['1.000', '3', 'JPY', '333'],
    ['99999999999999,99', '1', 'EUR', '99999999999999,99'],
  ])('%s in %s (%s) is about %s', (total, count, currency, expected) => {
    expect(installmentPreview(total, count, currency)).toBe(expected);
  });

  it('says nothing about a value it cannot read', () => {
    expect(installmentPreview('1,234', '2', 'EUR')).toBeNull();
    expect(installmentPreview('10', '0', 'EUR')).toBeNull();
  });
});

describe('what is sent', () => {
  it('throws instead of sending something it cannot read', () => {
    expect(() => toApiDecimal('1,234', amountRule('EUR'))).toThrow(/2 casas/);
  });
});

describe('compareDecimal', () => {
  it('compares decimal strings exactly, without Number', () => {
    expect(compareDecimal('1000.00', '254.50')).toBe(1);
    expect(compareDecimal('254.50', '254.50')).toBe(0);
    expect(compareDecimal('254.49', '254.50')).toBe(-1);
    expect(compareDecimal('-0.01', '0')).toBe(-1);
    expect(compareDecimal('12345678901234567.89', '12345678901234567.8')).toBe(1);
  });

  it('does not drop digits past the twelfth decimal place', () => {
    expect(compareDecimal('0.1234567890123', '0.1234567890124')).toBe(-1);
    expect(compareDecimal('0.1234567890125', '0.1234567890125')).toBe(0);
  });

  it('refuses a comma as decimal separator instead of throwing a parser error', () => {
    expect(() => compareDecimal('5,30', '5.30')).toThrow(RangeError);
    expect(() => compareDecimal('5.30', '1.000,00')).toThrow(RangeError);
  });
});

describe('rule defaults: a minus is refused unless the field asks for it', () => {
  it('amountRule and quantityRule default to unsigned, with the currency unit in upper case', () => {
    expect(amountRule('EUR')).toEqual({ maxDecimals: 2, signed: false, unit: 'EUR' });
    expect(amountRule('jpy')).toEqual({ maxDecimals: 0, signed: false, unit: 'JPY' });
    expect(quantityRule()).toEqual({ maxDecimals: 6, signed: false });
  });

  it('refuses a minus through the default rule, even on the reading path', () => {
    const r = readDecimal('-1,00', amountRule('EUR'));
    expect(r.ok).toBe(false);
    expect(readDecimal('-1,00', quantityRule()).ok).toBe(false);
  });
});

describe('sameDecimal', () => {
  it('treats trailing zeros and the comma as the same number', () => {
    expect(sameDecimal('1,50', '1.5')).toBe(true);
    expect(sameDecimal('12', '12.000')).toBe(true);
  });

  it('tells different numbers apart', () => {
    expect(sameDecimal('1,51', '1.5')).toBe(false);
    expect(sameDecimal('10', '1.0')).toBe(false);
  });
});

describe('readField for a prefilled value', () => {
  it('returns the untouched prefill as a plain dotted number, never grouped', () => {
    const prefilled = '1,234';
    expect(readField(prefilled, amountRule('LYD'), prefilled)).toEqual({ ok: true, value: '1.234', grouped: false });
  });

  it('reads a changed field with the normal rule, so grouping is reported', () => {
    expect(readField('1.234,50', amountRule('EUR'), '1,00')).toEqual({ ok: true, value: '1234.50', grouped: true });
  });
});
