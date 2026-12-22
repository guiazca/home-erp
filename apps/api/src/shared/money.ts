import { Decimal } from 'decimal.js';
import { textOrCode } from '../http/error-catalog';

/**
 * Aritmética monetária.
 *
 * O tipo `number` NUNCA entra num caminho de cálculo monetário — apenas na
 * formatação final para apresentação. Ver ADR-0013.
 *
 * Persistência em Decimal(20,6); taxas de câmbio em Decimal(24,12).
 */

// 28 dígitos significativos chegam com folga para montantes domésticos e
// preservam precisão em cadeias de multiplicação de tarifas.
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_EVEN });

export const MONEY_SCALE = 6;
export const RATE_SCALE = 12;

/** Número de casas decimais em que a moeda é efetivamente cotada. */
// ISO 4217. Every currency not listed has two. The web keeps the same table.
const CURRENCY_MINOR_UNITS: Record<string, number> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  CLF: 4,
  UYW: 4,
};

export function minorUnits(currency: string): number {
  return CURRENCY_MINOR_UNITS[currency.toUpperCase()] ?? 2;
}

export type MoneyInput = string | number | Decimal;

/**
 * Converte para Decimal. Aceita `number` apenas na fronteira de entrada — por
 * exemplo, um valor vindo de JSON — e nunca em cálculo intermédio.
 */
export function toDecimal(value: MoneyInput): Decimal {
  if (value instanceof Decimal) return value;
  const d = new Decimal(value);
  if (!d.isFinite()) {
    throw new Error(textOrCode('MONEY_VALUE_INVALID', { value: String(value) }));
  }
  return d;
}

/** Serializa para persistência e para o contrato da API, sempre como string. */
export function toMoneyString(value: MoneyInput): string {
  return toDecimal(value).toFixed(MONEY_SCALE);
}

// Thousands groups of digits, counted from the right. Matches the web's grouping.
const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;

/**
 * Montante para mensagens ao utilizador, como o web o mostra: vírgula decimal,
 * as casas decimais da moeda (ISO 4217) e espaço não separável nos milhares
 * (ex.: "1 500,00 EUR", "1,500 BHD"). Nunca usar para persistir ou para a API:
 * a API e a persistência ficam em ponto (`toMoneyString`).
 */
/**
 * The digits of an amount for a person: decimal comma, the currency's decimals
 * (ISO 4217), no-break space between thousands. No currency code: a catalog text
 * places the code itself.
 */
export function moneyDigits(value: MoneyInput, currency?: string): string {
  const fixed = toDecimal(value).toFixed(currency ? minorUnits(currency) : 2);
  const negative = fixed.startsWith('-');
  const [whole = '', fraction] = fixed.replace(/^-/, '').split('.');
  return `${negative ? '-' : ''}${whole.replace(THOUSANDS, '\u00a0')}${fraction === undefined ? '' : `,${fraction}`}`;
}

/** An amount for a message, with its currency code: «1 500,00 EUR». */
export function moneyText(value: MoneyInput, currency?: string): string {
  const digits = moneyDigits(value, currency);
  return currency ? `${digits} ${currency}` : digits;
}

/**
 * Percentagem para mensagens: o número com a vírgula decimal, sem o símbolo
 * (quem escreve põe o «%»). Texto em tudo, sem `number`.
 */
export function percentText(value: MoneyInput, decimals = 1): string {
  return toDecimal(value).toFixed(decimals).replace('.', ',');
}

export function toRateString(value: MoneyInput): string {
  return toDecimal(value).toFixed(RATE_SCALE);
}

export function add(...values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0));
}

export function subtract(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).minus(toDecimal(b));
}

export function multiply(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).times(toDecimal(b));
}

export function negate(a: MoneyInput): Decimal {
  return toDecimal(a).negated();
}

export function isZero(a: MoneyInput): boolean {
  return toDecimal(a).isZero();
}

/**
 * Arredonda para as casas decimais da moeda. O arredondamento é sempre
 * explícito — nunca deixado ao comportamento por omissão da linguagem.
 */
export function roundToCurrency(value: MoneyInput, currency: string): Decimal {
  return toDecimal(value).toDecimalPlaces(minorUnits(currency), Decimal.ROUND_HALF_EVEN);
}

/**
 * Converte um montante usando uma taxa, arredondando para a moeda de destino.
 * A taxa é sempre `1 unidade de origem = rate unidades de destino`.
 */
export function convert(amount: MoneyInput, rate: MoneyInput, toCurrency: string): Decimal {
  return roundToCurrency(multiply(amount, rate), toCurrency);
}

/**
 * Divide um montante em N parcelas sem perder cêntimos.
 *
 * €1.000 em 3 não dá três valores iguais. O resíduo é distribuído uma unidade
 * mínima de cada vez pelas ÚLTIMAS parcelas, de forma explícita e testada.
 *
 * Porquê distribuir em vez de somar tudo na última: acumular o resíduo numa só
 * parcela funciona para 1000/3, onde o resíduo é um cêntimo, mas degrada-se
 * depressa. €100 em 7 daria uma última parcela quatro cêntimos acima das
 * outras, e a diferença cresce com o número de parcelas. Distribuindo, a
 * diferença entre a maior e a menor parcela é sempre, no máximo, uma unidade
 * mínima da moeda.
 *
 *   1000,00 em 3  →  333,33 · 333,33 · 333,34
 *    100,00 em 7  →  14,28 · 14,28 · 14,28 · 14,29 · 14,29 · 14,29 · 14,29
 */
export function splitIntoInstallments(total: MoneyInput, count: number, currency: string): Decimal[] {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(textOrCode('INSTALLMENT_COUNT_INVALID', { count }));
  }

  const totalDec = roundToCurrency(total, currency);
  const scale = minorUnits(currency);
  const unit = new Decimal(10).toPower(-scale); // 0.01 em EUR, 1 em JPY

  // Trabalhar em unidades mínimas inteiras evita qualquer ambiguidade de
  // arredondamento na distribuição.
  const totalMinor = totalDec.dividedBy(unit).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);

  if (totalMinor.lessThan(count)) {
    throw new Error(textOrCode('INSTALLMENT_SPLIT_TOO_SMALL', { total: moneyDigits(totalDec, currency), currency, count }));
  }

  const baseMinor = totalMinor.dividedBy(count).toDecimalPlaces(0, Decimal.ROUND_DOWN);
  const remainder = totalMinor.minus(baseMinor.times(count)).toNumber();

  // As `remainder` últimas parcelas levam uma unidade mínima a mais.
  const firstIndexWithExtra = count - remainder;

  return Array.from({ length: count }, (_, index) => {
    const minor = index >= firstIndexWithExtra ? baseMinor.plus(1) : baseMinor;
    return minor.times(unit).toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN);
  });
}

/**
 * Formata com casas fixas, sem produzir zero negativo.
 *
 * Um resíduo de cálculo da ordem de 1e-9 formatado a seis casas produz
 * "-0.000000". É matematicamente defensável e, mostrado a um utilizador, é
 * simplesmente errado: não existe menos zero euros.
 */
export function toFixedNoNegativeZero(value: MoneyInput, decimalPlaces: number): string {
  const formatted = toDecimal(value).toFixed(decimalPlaces);
  return /^-0(\.0+)?$/.test(formatted) ? formatted.slice(1) : formatted;
}

/**
 * Invariante da partida dobrada: a soma das linhas de uma transação é zero.
 *
 * Só é verificável dentro de uma mesma moeda. Transações multimoeda equilibram
 * por moeda — uma transferência EUR→BRL tem duas moedas e cada uma tem de
 * fechar contra a sua contrapartida de conversão.
 */
export function sumsToZero(amounts: MoneyInput[]): boolean {
  return add(...amounts).isZero();
}
