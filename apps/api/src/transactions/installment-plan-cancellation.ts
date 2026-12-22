/**
 * Regra de elegibilidade para cancelar as parcelas futuras de um parcelamento (issue #2).
 *
 * Só uma parcela ainda faturada (BILLED) numa fatura OPEN pode ser cancelada: a fatura
 * ainda pode mudar. Parcelas em faturas fechadas, pagas, parcialmente pagas ou vencidas
 * mantêm-se, para não reescrever um extrato já fechado. Parcelas já canceladas não contam.
 */

export type InstallmentStatusValue = 'SCHEDULED' | 'BILLED' | 'PAID' | 'CANCELLED';
export type StatementStatusValue = 'OPEN' | 'CLOSED' | 'PAID' | 'PARTIALLY_PAID' | 'OVERDUE';

export interface InstallmentForCancellation {
  id: string;
  sequence: number;
  status: InstallmentStatusValue;
  /** null when the installment is not yet in a statement. */
  statementStatus: StatementStatusValue | null;
}

export interface FutureInstallmentSplit {
  /** Ids to cancel, in the order received. */
  cancellableIds: string[];
  /** Sequences that stay as they are, sorted. */
  keptSequences: number[];
  alreadyCancelledCount: number;
}

export function splitFutureInstallments(installments: InstallmentForCancellation[]): FutureInstallmentSplit {
  const cancellableIds: string[] = [];
  const keptSequences: number[] = [];
  let alreadyCancelledCount = 0;

  for (const installment of installments) {
    if (installment.status === 'CANCELLED') {
      alreadyCancelledCount += 1;
      continue;
    }
    if (installment.status === 'BILLED' && installment.statementStatus === 'OPEN') {
      cancellableIds.push(installment.id);
    } else {
      keptSequences.push(installment.sequence);
    }
  }

  keptSequences.sort((a, b) => a - b);
  return { cancellableIds, keptSequences, alreadyCancelledCount };
}
