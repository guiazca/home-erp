import { textOrCode } from '../../../shared/error-catalog';
import { toDecimal, type MoneyInput } from '../../../shared/money';

/**
 * Conciliação de carregamentos de cartões alimentação com movimentos bancários
 * (issue #288, ADR-0017).
 *
 * Função pura: não lê a base de dados nem escreve nada. Só sugere; nunca liga
 * nem altera um registo. Datas são dias civis (YYYY-MM-DD). Montantes são
 * comparados como decimais exatos, nunca como number.
 *
 * Dois casos distinguem-se pelo sentido do dinheiro:
 * - Carregamento financiado pelo próprio banco: já existe uma `TRANSFER` do banco
 *   para o cartão. Se o carregamento também for lançado como `BENEFIT_LOAD`, o
 *   saldo do cartão conta duas vezes. Esta é a duplicação que a conciliação evita.
 * - Carregamento do empregador: não há movimento bancário. Sem candidato, a
 *   ausência é o resultado normal, não um erro.
 */

/** Dias de diferença admitidos entre o carregamento e o movimento bancário. */
export const TOP_UP_MATCH_WINDOW_DAYS = 3;

export interface TopUpToMatch {
  id: string;
  /** Dia civil do carregamento. */
  date: string;
  amount: MoneyInput;
  currency: string;
}

export interface BankOutflowToMatch {
  transactionId: string;
  /** Dia civil do movimento bancário. */
  date: string;
  /** Montante saído da conta bancária, positivo. */
  amount: MoneyInput;
  currency: string;
  /** A mesma transação já tem uma linha positiva no cartão (carregamento por transferência). */
  alreadyLoadsCard: boolean;
}

export type TopUpMatchKind =
  /** A transferência do banco já carregou este cartão: lançar também o carregamento duplica o saldo. */
  | 'SAME_LOAD_AS_TRANSFER'
  /** Saída bancária de mesmo montante, sem ligação ao cartão: possível origem do dinheiro. */
  | 'POSSIBLE_BANK_SOURCE';

export interface TopUpMatchSuggestion {
  transactionId: string;
  kind: TopUpMatchKind;
  /** Diferença absoluta em dias civis entre o carregamento e o movimento. */
  daysApart: number;
}

export interface TopUpMatchResult {
  topUpId: string;
  /** Ordenadas pela menor diferença de dias; em empate, pelo id da transação. */
  suggestions: TopUpMatchSuggestion[];
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Dia civil como número de dias desde 1970-01-01. Exato: meia-noite UTC é múltiplo de 24h. */
function dayNumber(iso: string): number {
  if (!ISO_DAY.test(iso)) throw new Error(textOrCode('BENEFIT_DATE_INVALID', { value: iso }));
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  const ms = Date.UTC(y, m - 1, d);
  const back = new Date(ms);
  // Rejeita datas inexistentes como 2026-02-30, que o Date normalizaria.
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) {
    throw new Error(textOrCode('BENEFIT_DATE_INVALID', { value: iso }));
  }
  return ms / DAY_MS;
}

/**
 * Para cada carregamento, lista as saídas bancárias candidatas: mesma moeda,
 * mesmo montante exato e dentro da janela de dias. Não escolhe nenhuma.
 */
export function matchTopUps(
  topUps: TopUpToMatch[],
  outflows: BankOutflowToMatch[],
  windowDays: number = TOP_UP_MATCH_WINDOW_DAYS,
): TopUpMatchResult[] {
  if (!Number.isInteger(windowDays) || windowDays < 0) {
    throw new Error(textOrCode('BENEFIT_MATCH_WINDOW_INVALID'));
  }

  return topUps.map((topUp) => {
    const amount = toDecimal(topUp.amount);
    const topUpDay = dayNumber(topUp.date);
    const suggestions: TopUpMatchSuggestion[] = [];

    for (const outflow of outflows) {
      if (outflow.currency !== topUp.currency) continue;
      if (!toDecimal(outflow.amount).equals(amount)) continue;
      const daysApart = Math.abs(dayNumber(outflow.date) - topUpDay);
      if (daysApart > windowDays) continue;
      suggestions.push({
        transactionId: outflow.transactionId,
        kind: outflow.alreadyLoadsCard ? 'SAME_LOAD_AS_TRANSFER' : 'POSSIBLE_BANK_SOURCE',
        daysApart,
      });
    }

    suggestions.sort((a, b) => a.daysApart - b.daysApart || a.transactionId.localeCompare(b.transactionId));
    return { topUpId: topUp.id, suggestions };
  });
}
