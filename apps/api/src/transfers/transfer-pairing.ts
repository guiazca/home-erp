import { toDecimal } from '../shared/money';

/**
 * Emparelhamento de transferências entre contas do mesmo household.
 *
 * Um débito num extrato e um crédito noutro extrato (contas do casal, ou
 * Brasil–Portugal) que são a mesma transferência entram como despesa e como
 * receita se ninguém os ligar. Estas funções só PROPÕEM pares; ligar exige
 * confirmação humana.
 */
export const SAME_CURRENCY_WINDOW_DAYS = 3;
/** Transferências internacionais demoram mais a liquidar. */
export const CROSS_CURRENCY_WINDOW_DAYS = 5;
/** Margem entre a taxa implícita e a taxa de relatório (comissões e spread). */
export const CROSS_CURRENCY_TOLERANCE = 0.1;

export interface PairItem {
  transactionId: string;
  accountId: string;
  accountName: string;
  date: Date;
  /** Montante assinado do lançamento da conta, na moeda da conta. */
  amount: string;
  currency: string;
  description: string;
}

export interface PairCandidate {
  debit: PairItem;
  credit: PairItem;
  crossCurrency: boolean;
  /** Unidades da moeda do crédito por 1 da do débito (só em câmbio). */
  impliedRate: string | null;
  /** O débito ou o crédito tem mais do que um par possível: o humano escolhe. */
  ambiguous: boolean;
}

const DAY_MS = 86_400_000;
const daysApart = (a: Date, b: Date) => Math.abs(Math.trunc((a.getTime() - b.getTime()) / DAY_MS));

export type RateLookup = (from: string, to: string, date: Date) => string | null;

/** Verdadeiro se o par cumpre as regras de emparelhamento. `rateFor` só é usado em câmbio. */
export function isPairable(debit: PairItem, credit: PairItem, rateFor?: RateLookup): boolean {
  if (debit.accountId === credit.accountId) return false;
  const d = toDecimal(debit.amount);
  const c = toDecimal(credit.amount);
  if (!d.isNegative() || !c.isPositive() || c.isZero()) return false;

  if (debit.currency === credit.currency) {
    return daysApart(debit.date, credit.date) <= SAME_CURRENCY_WINDOW_DAYS && d.abs().equals(c);
  }
  if (daysApart(debit.date, credit.date) > CROSS_CURRENCY_WINDOW_DAYS) return false;
  const reference = rateFor?.(debit.currency, credit.currency, debit.date);
  if (!reference) return false;
  const implied = c.div(d.abs());
  const ref = toDecimal(reference);
  return implied.minus(ref).abs().div(ref).lte(CROSS_CURRENCY_TOLERANCE);
}

export function findTransferCandidates(items: PairItem[], rateFor?: RateLookup): PairCandidate[] {
  const debits = items.filter((i) => toDecimal(i.amount).isNegative());
  const credits = items.filter((i) => toDecimal(i.amount).isPositive() && !toDecimal(i.amount).isZero());

  const pairs: Array<{ debit: PairItem; credit: PairItem }> = [];
  for (const debit of debits) {
    for (const credit of credits) {
      if (isPairable(debit, credit, rateFor)) pairs.push({ debit, credit });
    }
  }
  const debitUse = new Map<string, number>();
  const creditUse = new Map<string, number>();
  for (const p of pairs) {
    debitUse.set(p.debit.transactionId, (debitUse.get(p.debit.transactionId) ?? 0) + 1);
    creditUse.set(p.credit.transactionId, (creditUse.get(p.credit.transactionId) ?? 0) + 1);
  }
  return pairs
    .map((p) => {
      const crossCurrency = p.debit.currency !== p.credit.currency;
      return {
        ...p,
        crossCurrency,
        impliedRate: crossCurrency
          ? toDecimal(p.credit.amount).div(toDecimal(p.debit.amount).abs()).toFixed(12)
          : null,
        ambiguous: (debitUse.get(p.debit.transactionId) ?? 0) > 1 || (creditUse.get(p.credit.transactionId) ?? 0) > 1,
      };
    })
    .sort((a, b) => a.debit.date.getTime() - b.debit.date.getTime());
}
