import { describe, expect, it } from 'vitest';
import { splitFutureInstallments } from './installment-plan-cancellation';

/**
 * Issue #2 (B): cancelar as parcelas futuras de um parcelamento, mantendo histórico.
 * Só entram parcelas ainda não faturadas em fatura fechada: uma fatura OPEN ainda pode
 * mudar; uma fatura fechada, paga ou vencida não se reescreve.
 *
 * Dados sintéticos.
 */
describe('splitFutureInstallments', () => {
  it('cancels billed installments whose statement is still open', () => {
    const result = splitFutureInstallments([
      { id: 'i3', sequence: 3, status: 'BILLED', statementStatus: 'OPEN' },
      { id: 'i4', sequence: 4, status: 'BILLED', statementStatus: 'OPEN' },
    ]);
    expect(result.cancellableIds).toEqual(['i3', 'i4']);
    expect(result.keptSequences).toEqual([]);
  });

  it('keeps installments whose statement is closed, paid, partly paid or overdue', () => {
    const result = splitFutureInstallments([
      { id: 'i1', sequence: 1, status: 'BILLED', statementStatus: 'PAID' },
      { id: 'i2', sequence: 2, status: 'BILLED', statementStatus: 'CLOSED' },
      { id: 'i3', sequence: 3, status: 'BILLED', statementStatus: 'PARTIALLY_PAID' },
      { id: 'i4', sequence: 4, status: 'BILLED', statementStatus: 'OVERDUE' },
    ]);
    expect(result.cancellableIds).toEqual([]);
    expect(result.keptSequences).toEqual([1, 2, 3, 4]);
  });

  it('never touches installments already cancelled, and does not count them as kept', () => {
    const result = splitFutureInstallments([
      { id: 'i1', sequence: 1, status: 'CANCELLED', statementStatus: 'OPEN' },
      { id: 'i2', sequence: 2, status: 'BILLED', statementStatus: 'OPEN' },
      { id: 'i3', sequence: 3, status: 'CANCELLED', statementStatus: 'CLOSED' },
    ]);
    expect(result.cancellableIds).toEqual(['i2']);
    expect(result.keptSequences).toEqual([]);
    expect(result.alreadyCancelledCount).toBe(2);
  });

  it('keeps installments with no statement or a paid status, never cancelling them', () => {
    const result = splitFutureInstallments([
      { id: 'i1', sequence: 1, status: 'PAID', statementStatus: 'OPEN' },
      { id: 'i2', sequence: 2, status: 'BILLED', statementStatus: null },
    ]);
    expect(result.cancellableIds).toEqual([]);
    expect(result.keptSequences).toEqual([1, 2]);
  });

  it('keeps the sequences sorted, whatever order the rows arrive in', () => {
    const result = splitFutureInstallments([
      { id: 'i5', sequence: 5, status: 'BILLED', statementStatus: 'CLOSED' },
      { id: 'i2', sequence: 2, status: 'BILLED', statementStatus: 'CLOSED' },
      { id: 'i4', sequence: 4, status: 'BILLED', statementStatus: 'OPEN' },
    ]);
    expect(result.keptSequences).toEqual([2, 5]);
    expect(result.cancellableIds).toEqual(['i4']);
  });
});
