import { toDecimal, toMoneyString } from '../../../shared/money';

/**
 * Política de conversão dos RELATÓRIOS (documentada em docs/operations/05-politica-cambio-relatorios.md).
 *
 * Para um movimento em `from` na data D, converte-se para `to` com a taxa
 * DIRETA (from→to) de data de referência mais recente que não seja posterior a
 * D e que não tenha mais de RATE_MAX_AGE_DAYS dias. Sem taxa que cumpra isto, o
 * movimento fica NÃO convertido. Nunca se inverte nem se encadeia taxas, e
 * nunca se usa uma taxa posterior ao movimento.
 */
export const RATE_MAX_AGE_DAYS = 31;

export interface RateRow {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  referenceDate: Date;
  source: string;
  createdAt: Date;
}

const DAY_MS = 86_400_000;
const day = (d: Date) => Math.floor(d.getTime() / DAY_MS);

export function pickRate(rates: RateRow[], from: string, to: string, date: Date): RateRow | null {
  let best: RateRow | null = null;
  for (const r of rates) {
    if (r.fromCurrency !== from || r.toCurrency !== to) continue;
    const age = day(date) - day(r.referenceDate);
    if (age < 0 || age > RATE_MAX_AGE_DAYS) continue;
    if (
      !best ||
      r.referenceDate > best.referenceDate ||
      // Same reference date: a later correction replaces the earlier record.
      (r.referenceDate.getTime() === best.referenceDate.getTime() && r.createdAt > best.createdAt)
    ) {
      best = r;
    }
  }
  return best;
}

export function convertAmount(amount: string, rate: string): string {
  return toMoneyString(toDecimal(amount).times(rate));
}

export interface RateUsage {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  referenceDate: string;
  source: string;
  movements: number;
}

interface ConvertibleTransaction {
  date?: Date;
  postings: { amount: string; currency: string; baseAmount: string | null }[];
}

/**
 * Fills `baseAmount` in memory (never persisted) for postings without one,
 * using the policy above. Postings that already carry a base amount are kept.
 */
export function applyReportingRates<T extends ConvertibleTransaction>(
  transactions: T[],
  rates: RateRow[],
  baseCurrency: string,
): { transactions: T[]; usage: RateUsage[] } {
  const usage = new Map<string, RateUsage>();
  const out = transactions.map((t) => {
    if (!t.date) return t;
    // Every rate this movement used, one entry each, so no rate of a multi-currency movement is lost (L1-05).
    const usedHere = new Map<string, RateRow>();
    const postings = t.postings.map((p) => {
      if (p.baseAmount !== null || p.currency === baseCurrency) return p;
      const rate = pickRate(rates, p.currency, baseCurrency, t.date!);
      if (!rate) return p;
      usedHere.set(rate.id, rate);
      return { ...p, baseAmount: convertAmount(p.amount, rate.rate) };
    });
    for (const r of usedHere.values()) {
      const u = usage.get(r.id) ?? {
        fromCurrency: r.fromCurrency,
        toCurrency: r.toCurrency,
        rate: r.rate,
        referenceDate: r.referenceDate.toISOString().slice(0, 10),
        source: r.source,
        movements: 0,
      };
      u.movements += 1;
      usage.set(r.id, u);
    }
    return { ...t, postings };
  });
  return { transactions: out, usage: [...usage.values()] };
}
