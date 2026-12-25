import { add, toDecimal, toMoneyString } from '../../../shared/money';

export interface BalancePosting {
  accountId: string;
  accountName: string;
  accountCurrency: string;
  amount: string;
  currency: string;
  baseAmount: string | null;
}

export interface BalanceSummary {
  accounts: { accountId: string; name: string; currency: string; balance: string }[];
  /** Balance totals per account currency; currencies are never added together. */
  byCurrency: { currency: string; balance: string }[];
  /** Sum of all accounts in the household base currency. */
  netWorth: string;
  /** Postings skipped because no base-currency value is available. */
  unconvertedCount: number;
}

/**
 * Pure aggregation of account balances from ledger postings (all kinds, so
 * transfers and card payments move balances but never income or expense).
 * The per-account balance uses the original amounts; net worth uses the
 * base amount, or the amount when already in the base currency.
 */
export function buildBalanceSummary(postings: BalancePosting[], baseCurrency: string): BalanceSummary {
  const accounts = new Map<string, { name: string; currency: string; balance: string }>();
  let netWorth = toDecimal('0');
  let unconvertedCount = 0;
  for (const p of postings) {
    // Counterpart legs of cross-currency transfers are not money in the account.
    if (p.currency !== p.accountCurrency) continue;
    const prev = accounts.get(p.accountId);
    accounts.set(p.accountId, {
      name: p.accountName,
      currency: p.accountCurrency,
      balance: toMoneyString(add(prev?.balance ?? '0', p.amount)),
    });
    const base = p.baseAmount ?? (p.currency === baseCurrency ? p.amount : null);
    if (base === null) {
      // A zero amount (an opening balance of 0) needs no conversion.
      if (!toDecimal(p.amount).isZero()) unconvertedCount += 1;
    } else netWorth = add(netWorth, base);
  }
  const totals = new Map<string, string>();
  for (const a of accounts.values()) {
    totals.set(a.currency, toMoneyString(add(totals.get(a.currency) ?? '0', a.balance)));
  }
  return {
    byCurrency: [...totals.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([currency, balance]) => ({ currency, balance })),
    accounts: [...accounts.entries()].map(([accountId, v]) => ({ accountId, ...v })),
    netWorth: toMoneyString(netWorth),
    unconvertedCount,
  };
}

/**
 * Database totals for one account and posting currency, opening balance included.
 * Same meaning as the postings in `buildBalanceSummary`, without loading each posting.
 */
export interface BalanceTotal {
  accountId: string;
  accountName: string;
  accountCurrency: string;
  isBenefit: boolean;
  currency: string;
  /** Sum of every amount in `currency`. */
  amount: string;
  /** Sum of the stored base amounts (postings without one add nothing). */
  storedBase: string;
  /** Sum of the non-zero amounts that have no stored base amount. */
  unbasedAmount: string;
  /** Number of those non-zero amounts. */
  unbasedCount: number;
}

/**
 * Same result as `buildBalanceSummary` for the same postings, computed from
 * per-account totals so the history is not loaded into memory.
 */
export function buildBalanceSummaryFromTotals(totals: BalanceTotal[], baseCurrency: string): BalanceSummary {
  const accounts = new Map<string, { name: string; currency: string; balance: string }>();
  let netWorth = toDecimal('0');
  let unconvertedCount = 0;
  for (const t of totals) {
    // Counterpart legs of cross-currency transfers are not money in the account.
    if (t.currency !== t.accountCurrency) continue;
    const prev = accounts.get(t.accountId);
    accounts.set(t.accountId, {
      name: t.accountName,
      currency: t.accountCurrency,
      balance: toMoneyString(add(prev?.balance ?? '0', t.amount)),
    });
    netWorth = add(netWorth, t.storedBase);
    if (t.currency === baseCurrency) netWorth = add(netWorth, t.unbasedAmount);
    else unconvertedCount += t.unbasedCount;
  }
  const byCurrency = new Map<string, string>();
  for (const a of accounts.values()) {
    byCurrency.set(a.currency, toMoneyString(add(byCurrency.get(a.currency) ?? '0', a.balance)));
  }
  return {
    byCurrency: [...byCurrency.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([currency, balance]) => ({ currency, balance })),
    accounts: [...accounts.entries()].map(([accountId, v]) => ({ accountId, ...v })),
    netWorth: toMoneyString(netWorth),
    unconvertedCount,
  };
}

export interface TransferCandidatePosting {
  id: string;
  accountId: string;
  date: Date;
  amount: string;
  currency: string;
}

const WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Counts movements that look like one half of an unpaired transfer: opposite
 * signs, same absolute amount and currency, different accounts, less than
 * three days apart. Informational only; pairing needs human confirmation.
 */
export function countTransferCandidates(items: TransferCandidatePosting[]): number {
  const flagged = new Set<string>();
  const debits = items.filter((i) => toDecimal(i.amount).isNegative());
  const credits = items.filter((i) => toDecimal(i.amount).isPositive() && !toDecimal(i.amount).isZero());
  for (const d of debits) {
    for (const c of credits) {
      if (d.accountId === c.accountId || d.currency !== c.currency) continue;
      if (!toDecimal(d.amount).abs().equals(toDecimal(c.amount))) continue;
      if (Math.abs(d.date.getTime() - c.date.getTime()) >= WINDOW_MS) continue;
      flagged.add(d.id);
      flagged.add(c.id);
    }
  }
  return flagged.size;
}
