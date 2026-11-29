import { BadRequestException } from '@nestjs/common';
import { minorUnits, toDecimal, type MoneyInput } from './money';

/**
 * Decision D8: an amount a person enters never has more decimals than its
 * currency, and is never rounded to fit. Exchange rates, unit prices and
 * quantities are not amounts and keep their precision.
 *
 * `exact` holds values the system itself says are there: what is stored and was
 * not changed, or what is still owed or eligible. A historical amount with more
 * decimals stays as it is, and can still be saved back or cleared to the last
 * unit. Anything else with those decimals is refused.
 *
 * Only for what people enter. Imports and entries derived from existing ones
 * skip it: where they share code with a typed path, that path passes a flag.
 */
export function assertCurrencyPrecision(
  value: string,
  currency: string,
  field: string,
  ...exact: Array<MoneyInput | null | undefined>
): void {
  const amount = toDecimal(value);
  const places = minorUnits(currency);
  if (amount.decimalPlaces() <= places) return;
  if (exact.some((known) => known !== null && known !== undefined && amount.equals(toDecimal(known)))) return;
  const limit = places === 0 ? 'não aceita casas decimais' : `aceita no máximo ${places} casas decimais`;
  throw new BadRequestException(`${field}: ${currency.toUpperCase()} ${limit}. O valor não é arredondado.`);
}
