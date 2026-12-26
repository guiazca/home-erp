import { Prisma } from '@prisma/client';
import { minorUnits, toDecimal } from '../../../shared/money';

/** The fewest decimals at which a quoted rate is taken as a rounding of the two amounts. */
const QUOTED_RATE_DECIMALS = 4;

/**
 * Whether a transfer's rate (received per unit sent) agrees with its two amounts (financial audit,
 * FIN-020): the amount sent at that rate is the amount received, within one minor unit of the
 * currency received; or the rate, quoted with four decimals or more, is the one of those amounts
 * rounded to its own decimals.
 */
export function rateMatchesAmounts(sent: string, received: string, rate: string, receivedCurrency: string): boolean {
  const from = new Prisma.Decimal(toDecimal(sent).toString());
  const to = new Prisma.Decimal(toDecimal(received).toString());
  const quoted = new Prisma.Decimal(toDecimal(rate).toString());
  const unit = new Prisma.Decimal(10).pow(-minorUnits(receivedCurrency));
  if (from.times(quoted).minus(to).abs().lessThanOrEqualTo(unit)) return true;
  const decimals = quoted.decimalPlaces();
  return decimals >= QUOTED_RATE_DECIMALS && !from.isZero() && quoted.equals(to.dividedBy(from).toDecimalPlaces(decimals));
}
