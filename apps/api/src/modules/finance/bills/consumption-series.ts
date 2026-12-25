import { textOrCode } from '../../../shared/error-catalog';
import { formatIso } from '../../../shared/dates';
import { add, subtract, toDecimal, toMoneyString } from '../../../shared/money';

/**
 * Histórico de consumo normalizado (issue #285). Lógica pura: sem base de dados.
 *
 * Dois períodos com comprimentos diferentes não se comparam em bruto: 62 m³ em 31
 * dias não é o mesmo que 62 m³ em 28. Por isso tudo se normaliza por dia. E só se
 * conclui uma variação de consumo quando as duas leituras são reais: uma leitura
 * estimada dá números, não uma conclusão.
 */

export type ReadingKind = 'ACTUAL' | 'ESTIMATED';

export interface SeriesLine {
  lineType: string;
  amount: string;
}

export interface SeriesBill {
  id: string;
  periodStart: Date;
  periodEnd: Date;
  totalAmount: string;
  currency: string;
  consumption: string | null;
  consumptionUnit: string | null;
  readingKind: ReadingKind | null;
  lines: SeriesLine[];
}

export interface NormalizedBill {
  id: string;
  periodStart: string;
  periodEnd: string;
  periodDays: number;
  currency: string;
  unit: string | null;
  readingKind: ReadingKind | null;
  totalAmount: string;
  consumption: string | null;
  /** Consumo por dia do período. Nulo sem consumo positivo. */
  dailyConsumption: string | null;
  /** Total por dia do período. */
  dailyAmount: string;
  /** Impostos e taxas (linhas TAX e FIXED_FEE). Nulo sem linhas. */
  taxAmount: string | null;
  /** Parcela de consumo: total menos impostos, taxas e outros encargos. Nulo sem linhas. */
  consumptionCharge: string | null;
  /** Preço unitário líquido de impostos: parcela de consumo a dividir pelo consumo. */
  unitPriceNet: string | null;
}

const DAY_MS = 86_400_000;

/** Dias do período, com início e fim incluídos. */
export function periodDays(start: Date, end: Date): number {
  // Civil dates are UTC midnights, so the difference is an exact number of days.
  return Math.trunc((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

export function normalizeBill(bill: SeriesBill): NormalizedBill {
  const days = periodDays(bill.periodStart, bill.periodEnd);
  const total = toDecimal(bill.totalAmount);
  const hasLines = bill.lines.length > 0;
  const sumOf = (types: string[]) => add(...bill.lines.filter((l) => types.includes(l.lineType)).map((l) => l.amount));

  const taxes = hasLines ? sumOf(['TAX', 'FIXED_FEE']) : null;
  const consumptionCharge = hasLines && taxes !== null ? subtract(subtract(total, taxes), sumOf(['OTHER'])) : null;

  // Um consumo de zero ou negativo não serve de base a nenhuma taxa.
  const consumed = bill.consumption !== null && toDecimal(bill.consumption).greaterThan(0) ? toDecimal(bill.consumption) : null;

  return {
    id: bill.id,
    periodStart: formatIso(bill.periodStart),
    periodEnd: formatIso(bill.periodEnd),
    periodDays: days,
    currency: bill.currency,
    unit: bill.consumptionUnit,
    readingKind: bill.readingKind,
    totalAmount: toMoneyString(total),
    consumption: consumed ? consumed.toFixed(6) : null,
    dailyConsumption: consumed ? consumed.dividedBy(days).toFixed(6) : null,
    dailyAmount: total.dividedBy(days).toFixed(6),
    taxAmount: taxes !== null ? toMoneyString(taxes) : null,
    consumptionCharge: consumptionCharge !== null ? toMoneyString(consumptionCharge) : null,
    unitPriceNet: consumed && consumptionCharge !== null ? consumptionCharge.dividedBy(consumed).toFixed(6) : null,
  };
}

export interface DailyComparison {
  fromBillId: string;
  toBillId: string;
  unit: string | null;
  /** Variação do consumo por dia, em percentagem. Nulo quando não é possível concluir. */
  dailyChangePercent: string | null;
  conclusive: boolean;
  /** Porque não há conclusão. Nulo quando há. */
  reason: string | null;
}

/**
 * Compara o consumo por dia de duas faturas. Só conclui com as duas leituras reais,
 * da mesma unidade e moeda. Caso contrário devolve o motivo, sem inventar uma causa.
 */
export function compareDaily(from: NormalizedBill, to: NormalizedBill): DailyComparison {
  const base = { fromBillId: from.id, toBillId: to.id, unit: from.unit };
  const notConcluded = (reason: string): DailyComparison => ({ ...base, dailyChangePercent: null, conclusive: false, reason });

  if (from.unit !== to.unit || from.currency !== to.currency) {
    return notConcluded(textOrCode('BILL_SERIES_NOT_COMPARABLE'));
  }
  if (from.dailyConsumption === null || to.dailyConsumption === null) {
    return notConcluded(textOrCode('BILL_SERIES_NO_CONSUMPTION'));
  }
  if (from.readingKind === null || to.readingKind === null) {
    return notConcluded(textOrCode('BILL_SERIES_UNKNOWN_READING'));
  }
  if (from.readingKind === 'ESTIMATED' || to.readingKind === 'ESTIMATED') {
    return notConcluded(textOrCode('BILL_SERIES_ESTIMATED_READING'));
  }
  const change = toDecimal(to.dailyConsumption).minus(from.dailyConsumption).dividedBy(from.dailyConsumption).times(100);
  return { ...base, dailyChangePercent: change.toFixed(2), conclusive: true, reason: null };
}

export interface YearTotal {
  year: number;
  unit: string | null;
  /** Amounts are in this currency only; a different currency is another line (FIN-36). */
  currency: string;
  bills: number;
  /** Dias cobertos pelas faturas do ano. Abaixo de 365 o total é parcial. */
  coveredDays: number;
  /** Consumo somado das faturas com consumo registado. Nulo se nenhuma o tem. */
  consumption: string | null;
  amount: string;
  actualBills: number;
  estimatedBills: number;
  unknownBills: number;
}

/**
 * Totais por ano, unidade e moeda. Uma fatura conta para o ano em que o seu período
 * termina. Unidades e moedas diferentes nunca se somam.
 */
export function yearTotals(rows: NormalizedBill[]): YearTotal[] {
  const groups = new Map<string, YearTotal & { consumed: string | null; amountSum: string }>();
  for (const row of rows) {
    const year = Number(row.periodEnd.slice(0, 4));
    const key = `${year}|${row.unit ?? ''}|${row.currency}`;
    const group = groups.get(key) ?? {
      year,
      unit: row.unit,
      currency: row.currency,
      bills: 0,
      coveredDays: 0,
      consumption: null,
      amount: '0',
      actualBills: 0,
      estimatedBills: 0,
      unknownBills: 0,
      consumed: null,
      amountSum: '0',
    };
    group.bills += 1;
    group.coveredDays += row.periodDays;
    group.amountSum = add(group.amountSum, row.totalAmount).toString();
    if (row.consumption !== null) group.consumed = add(group.consumed ?? '0', row.consumption).toString();
    if (row.readingKind === 'ACTUAL') group.actualBills += 1;
    else if (row.readingKind === 'ESTIMATED') group.estimatedBills += 1;
    else group.unknownBills += 1;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ consumed, amountSum, ...total }) => ({
      ...total,
      consumption: consumed === null ? null : toDecimal(consumed).toFixed(6),
      amount: toMoneyString(amountSum),
    }))
    .sort((a, b) => a.year - b.year || (a.unit ?? '').localeCompare(b.unit ?? '') || a.currency.localeCompare(b.currency));
}
