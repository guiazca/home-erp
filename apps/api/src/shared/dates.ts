/**
 * Datas financeiras.
 *
 * Regras que este módulo materializa:
 *   - Datas civis (data de uma compra, vencimento) são tratadas como Y-M-D puro,
 *     sem instante e sem timezone. Guardar "meia-noite algures" é a origem
 *     clássica de erros de um dia.
 *   - Um dia de fecho 31 num mês de 30 dias resolve para o último dia do mês.
 *   - Nada aqui depende da data real em que o código corre.
 */

import { textOrCode } from './error-catalog';

export type CivilDate = { year: number; month: number; day: number };

/** Cria uma data civil a partir de Y-M-D, em UTC, para persistir como `date`. */
export function civilDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export function toCivil(date: Date): CivilDate {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

export function formatIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseIso(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(textOrCode('DATE_INVALID', { value }));
  return civilDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** Número de dias do mês. Trata anos bissextos corretamente. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Resolve um dia nominal para uma data real do mês.
 * O dia 31 em fevereiro resolve para 28 (ou 29 em ano bissexto).
 */
export function resolveDayInMonth(year: number, month: number, nominalDay: number): Date {
  const max = daysInMonth(year, month);
  return civilDate(year, month, Math.min(nominalDay, max));
}

/** Avança N meses preservando a intenção do dia nominal. */
export function addMonths(date: Date, months: number): Date {
  const c = toCivil(date);
  const totalMonths = c.year * 12 + (c.month - 1) + months;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  return resolveDayInMonth(year, month, c.day);
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function startOfMonth(date: Date): Date {
  const c = toCivil(date);
  return civilDate(c.year, c.month, 1);
}

export function endOfMonth(date: Date): Date {
  const c = toCivil(date);
  return civilDate(c.year, c.month, daysInMonth(c.year, c.month));
}

export function compareDates(a: Date, b: Date): number {
  return a.getTime() - b.getTime();
}

export function isSameOrBefore(a: Date, b: Date): boolean {
  return a.getTime() <= b.getTime();
}

// ---------------------------------------------------------------------------
// Ciclo de cartão de crédito
// ---------------------------------------------------------------------------

export interface StatementCycle {
  periodStart: Date;
  periodEnd: Date;
  closingDate: Date;
  dueDate: Date;
}

/**
 * Determina em que fatura entra uma compra.
 *
 * Regra: se a compra ocorre até ao dia de fecho inclusive, entra na fatura que
 * fecha nesse mês; caso contrário, na do mês seguinte.
 *
 * O vencimento cai no mês seguinte ao fecho quando `dueDay <= closingDay` — é o
 * caso normal: fecha a 25 de agosto, vence a 8 de setembro.
 *
 * Esta lógica vive no domínio e NUNCA no frontend. Ver secção 11 do estudo
 * financeiro.
 */
export function resolveStatementCycle(purchaseDate: Date, closingDay: number, dueDay: number): StatementCycle {
  const c = toCivil(purchaseDate);
  const closingThisMonth = resolveDayInMonth(c.year, c.month, closingDay);

  // Mês em que a fatura fecha.
  const closingDate = isSameOrBefore(purchaseDate, closingThisMonth) ? closingThisMonth : addMonths(closingThisMonth, 1);

  return cycleClosingIn(toCivil(closingDate).year, toCivil(closingDate).month, closingDay, dueDay);
}

/** Ciclo cuja fatura FECHA no mês indicado (ano e mês civis). */
export function cycleClosingIn(year: number, month: number, closingDay: number, dueDay: number): StatementCycle {
  const closingDate = resolveDayInMonth(year, month, closingDay);

  // O período começa no dia seguinte ao fecho anterior.
  const previousClosing = addMonths(startOfMonth(closingDate), -1);
  const prevCivil = toCivil(previousClosing);
  const periodStart = addDays(resolveDayInMonth(prevCivil.year, prevCivil.month, closingDay), 1);

  // Vencimento: se o dia de vencimento é posterior ao de fecho, cai no mesmo
  // mês; caso contrário, no mês seguinte.
  // FIN-99: in short months the due day can resolve to the closing day (or before it),
  // so the due date then moves to the next month too: it is always after the closing.
  const nextMonthDue = () => {
    const nc = toCivil(addMonths(startOfMonth(closingDate), 1));
    return resolveDayInMonth(nc.year, nc.month, dueDay);
  };
  const sameMonthDue = dueDay > closingDay ? resolveDayInMonth(year, month, dueDay) : null;
  const dueDate = sameMonthDue && sameMonthDue.getTime() > closingDate.getTime() ? sameMonthDue : nextMonthDue();

  return { periodStart, periodEnd: closingDate, closingDate, dueDate };
}

/**
 * Ciclos (faturas) de uma compra parcelada: a 1.ª parcela entra na fatura do
 * ciclo da compra (ou na que fecha em `firstClosingMonth`, 'YYYY-MM', quando o
 * utilizador a ajusta) e cada parcela seguinte na fatura do mês a seguir.
 */
export function installmentCycles(
  purchaseDate: Date,
  count: number,
  closingDay: number,
  dueDay: number,
  firstClosingMonth?: string,
): StatementCycle[] {
  let year: number;
  let month: number;
  if (firstClosingMonth) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(firstClosingMonth);
    if (!m) throw new Error(textOrCode('MONTH_INVALID', { value: firstClosingMonth }));
    year = Number(m[1]);
    month = Number(m[2]);
  } else {
    const first = toCivil(resolveStatementCycle(purchaseDate, closingDay, dueDay).closingDate);
    year = first.year;
    month = first.month;
  }
  const cycles: StatementCycle[] = [];
  for (let i = 0; i < count; i++) {
    const total = year * 12 + (month - 1) + i;
    cycles.push(cycleClosingIn(Math.floor(total / 12), (total % 12) + 1, closingDay, dueDay));
  }
  return cycles;
}

/** Gera as datas de vencimento de uma série de parcelas. */
export function installmentDueDates(
  firstDueDate: Date,
  count: number,
  frequency: 'MONTHLY' | 'WEEKLY' | 'BIWEEKLY' | 'QUARTERLY' | 'ANNUAL' = 'MONTHLY',
): Date[] {
  const dates: Date[] = [];
  for (let i = 0; i < count; i++) {
    switch (frequency) {
      case 'WEEKLY':
        dates.push(addDays(firstDueDate, i * 7));
        break;
      case 'BIWEEKLY':
        dates.push(addDays(firstDueDate, i * 14));
        break;
      case 'QUARTERLY':
        dates.push(addMonths(firstDueDate, i * 3));
        break;
      case 'ANNUAL':
        dates.push(addMonths(firstDueDate, i * 12));
        break;
      default:
        dates.push(addMonths(firstDueDate, i));
    }
  }
  return dates;
}
