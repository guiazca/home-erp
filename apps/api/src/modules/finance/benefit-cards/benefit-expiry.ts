import { errorText, textOrCode } from '../../../shared/error-catalog';
import { addDays, formatIso, parseIso } from '../../../shared/dates';
import { add, moneyText, subtract, toDecimal, type MoneyInput } from '../../../shared/money';

/**
 * Validade dos saldos de cartões alimentação (issue #287).
 *
 * Função pura: não lê a base de dados nem o relógio. O utilizador regista a
 * validade; nunca se infere de regras do emissor. Datas são dias civis
 * (YYYY-MM-DD) comparados como texto, sem fuso horário.
 *
 * Um dia de validade conta como válido nesse dia; expira no dia seguinte.
 */

/** Parcela de saldo que ainda existe e tem, ou não, uma validade registada. */
export interface ValidityBucket {
  amount: MoneyInput;
  /** Último dia válido (civil), ou null quando não há validade registada. */
  validUntil: string | null;
}

export interface ScheduledValidity {
  validUntil: string;
  amount: string;
}

export interface ValiditySummary {
  /** Saldo sem validade registada. Não muda o comportamento atual. */
  withoutValidity: string;
  /** Saldo com validade futura, agrupado por dia, em ordem crescente. */
  scheduled: ScheduledValidity[];
  /** Subconjunto de `scheduled` que expira dentro da janela de alerta. */
  expiringSoon: ScheduledValidity[];
  /** Saldo cuja validade já passou. */
  expired: string;
  /** Há algum saldo a expirar dentro da janela (para «Precisa de atenção»). */
  alert: boolean;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Título e descrição do alerta «Precisa de atenção» para um saldo que expira.
 * Texto para o utilizador: data em dia/mês/ano e montante com vírgula decimal.
 */
export function expiringBalanceCopy(input: { cardName: string; amount: MoneyInput; currency: string; validUntil: string }): {
  title: string;
  description: string;
} {
  assertDay(input.validUntil);
  const [year, month, day] = input.validUntil.split('-');
  const date = `${day}/${month}/${year}`;
  return {
    title: errorText('BENEFIT_VALIDITY_ALERT_TITLE', { date, cardName: input.cardName }) ?? 'BENEFIT_VALIDITY_ALERT_TITLE',
    description:
      errorText('BENEFIT_VALIDITY_ALERT_DESCRIPTION', {
        amount: moneyText(input.amount, input.currency),
        date,
      }) ?? 'BENEFIT_VALIDITY_ALERT_DESCRIPTION',
  };
}

function assertDay(value: string): void {
  if (!ISO_DAY.test(value)) throw new Error(textOrCode('BENEFIT_DATE_INVALID', { value }));
  // Rejeita datas inexistentes como 2026-02-30 (parseIso lança para formatos inválidos).
  if (formatIso(parseIso(value)) !== value) throw new Error(textOrCode('BENEFIT_DATE_INVALID', { value }));
}

function assertAmount(value: MoneyInput): void {
  const d = toDecimal(value);
  if (d.isNegative()) throw new Error(textOrCode('BENEFIT_AMOUNT_NEGATIVE', { value: moneyText(d) }));
}

export function summarizeValidity(buckets: ValidityBucket[], todayIso: string, alertDays: number): ValiditySummary {
  assertDay(todayIso);
  if (!Number.isInteger(alertDays) || alertDays < 0) {
    throw new Error(textOrCode('BENEFIT_ALERT_WINDOW_INVALID'));
  }

  const windowEnd = formatIso(addDays(parseIso(todayIso), alertDays));
  const withoutValidity: MoneyInput[] = [];
  const expiredParts: MoneyInput[] = [];
  const byDay = new Map<string, MoneyInput[]>();

  for (const bucket of buckets) {
    assertAmount(bucket.amount);
    if (toDecimal(bucket.amount).isZero()) continue;
    if (bucket.validUntil === null) {
      withoutValidity.push(bucket.amount);
      continue;
    }
    assertDay(bucket.validUntil);
    if (bucket.validUntil < todayIso) {
      expiredParts.push(bucket.amount);
      continue;
    }
    const parts = byDay.get(bucket.validUntil) ?? [];
    parts.push(bucket.amount);
    byDay.set(bucket.validUntil, parts);
  }

  const scheduled: ScheduledValidity[] = [...byDay.keys()].sort().map((validUntil) => ({
    validUntil,
    amount: add(...byDay.get(validUntil)!).toFixed(),
  }));
  const expiringSoon = scheduled.filter((s) => s.validUntil <= windowEnd);

  return {
    withoutValidity: add(...withoutValidity).toFixed(),
    scheduled,
    expiringSoon,
    expired: add(...expiredParts).toFixed(),
    alert: expiringSoon.length > 0,
  };
}

/**
 * Saldo que resta em cada parcela depois de consumido `consumed`. Consome
 * primeiro a parcela que expira mais cedo e as sem validade por último, para que
 * os alertas vejam o que realmente sobra. Devolve as parcelas por ordem de
 * validade (sem validade no fim).
 */
export function remainingByValidity(buckets: ValidityBucket[], consumed: MoneyInput): { amount: string; validUntil: string | null }[] {
  assertAmount(consumed);
  for (const bucket of buckets) {
    assertAmount(bucket.amount);
    if (bucket.validUntil !== null) assertDay(bucket.validUntil);
  }
  const total = add(...buckets.map((b) => b.amount));
  let toConsume = toDecimal(consumed);
  if (toConsume.greaterThan(total)) throw new Error(textOrCode('BENEFIT_CONSUMPTION_EXCEEDS_BALANCE'));

  const ordered = [...buckets].sort((a, b) => {
    if (a.validUntil === b.validUntil) return 0;
    if (a.validUntil === null) return 1;
    if (b.validUntil === null) return -1;
    return a.validUntil < b.validUntil ? -1 : 1;
  });

  return ordered.map((bucket) => {
    const amount = toDecimal(bucket.amount);
    const take = amount.lessThan(toConsume) ? amount : toConsume;
    toConsume = subtract(toConsume, take);
    return { amount: subtract(amount, take).toFixed(), validUntil: bucket.validUntil };
  });
}

/**
 * Validade do saldo atual de um cartão. `loads` são os carregamentos com a
 * validade registada (ou null). `creditedOutsideLoads` é o que entrou no cartão
 * por outra via (saldo inicial, transferências, estornos, ajustes): não tem
 * validade. O consumo é o total creditado menos o saldo, e gasta primeiro as
 * parcelas datadas e por último as sem validade (ADR-0039 §3).
 */
export function validityOfBalance(
  loads: ValidityBucket[],
  balance: MoneyInput,
  todayIso: string,
  alertDays: number,
  creditedOutsideLoads: MoneyInput = '0',
): ValiditySummary {
  const outside = toDecimal(creditedOutsideLoads);
  const current = toDecimal(balance);
  const buckets: ValidityBucket[] = [...loads];
  if (outside.greaterThan(0)) buckets.push({ amount: outside, validUntil: null });
  // What the dated and undated parts add up to, which a negative adjustment does not reduce.
  const inParts = add(...buckets.map((bucket) => bucket.amount));
  let consumed = toDecimal(0);
  if (current.lessThan(inParts)) {
    // Never more than the parts hold, and never negative: a card may owe money (FIN-003).
    const spent = inParts.minus(current);
    consumed = spent.greaterThan(inParts) ? inParts : spent;
  } else if (current.greaterThan(inParts)) {
    // Valor sem origem conhecida: não se mostra como validade, fica sem validade.
    buckets.push({ amount: current.minus(inParts), validUntil: null });
  }
  return summarizeValidity(remainingByValidity(buckets, consumed), todayIso, alertDays);
}
