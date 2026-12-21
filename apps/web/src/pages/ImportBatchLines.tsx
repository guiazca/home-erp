import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type PreviewRecord } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import { useCursorPaging } from '../lib/use-cursor-paging';
import { Alert } from '../ui';
import { reasonText, type Reason } from '../lib/problem-text';

type PastLine = PreviewRecord & {
  destination: {
    imported: boolean;
    transaction: { id: string; status: string } | null;
    /** Why the last confirmation did not import the line; null when none was stored. */
    refusal?: { kind: 'REFUSED' | 'SKIPPED'; reason: Reason | null } | null;
  };
};
interface PastBatch {
  account: { currency: string } | null;
  records: PastLine[];
  nextCursor: string | null;
}

const destinationText = ({ imported, transaction, refusal }: PastLine['destination']): string => {
  if (!imported) {
    if (!refusal) return 'Não importada';
    const label = refusal.kind === 'REFUSED' ? 'Recusada' : 'Ignorada';
    return refusal.reason ? `${label}: ${reasonText(refusal.reason)}` : label;
  }
  if (!transaction) return 'Importada; não há lançamento associado a esta linha';
  const state = transaction.status === 'CANCELLED' ? 'anulado' : 'não anulado';
  return `Importada: lançamento ${transaction.id} (${state})`;
};

/**
 * Old batches may keep the currency cell as the file wrote it. Anything that is
 * not shaped like a code is shown as stored: never converted, never assumed.
 */
const amountText = (amount: string, currency: string, locale: string): string =>
  /^[A-Za-z]{3}$/.test(currency) ? formatMoney(amount, currency, locale) : `${amount} ${currency}`;

/** Where each line of a past import went. Read only. */
export function ImportBatchLines({ batchId, locale, onClose }: { batchId: string; locale: string; onClose: () => void }) {
  const paging = useCursorPaging(batchId);
  const batch = useQuery<PastBatch>({
    queryKey: ['imports', batchId, 'lines', paging.cursor],
    queryFn: () =>
      api.get<PastBatch>(
        `/imports/${batchId}/preview${paging.cursor ? `?cursor=${encodeURIComponent(paging.cursor)}` : ''}`,
      ),
  });
  // A line cursor that no longer exists answers an empty page: start again from the first page.
  const lineCursorGone = paging.cursor !== null && batch.data !== undefined && batch.data.records.length === 0;
  const [restarted, setRestarted] = useState(false);
  const resetLines = paging.reset;
  useEffect(() => {
    if (!lineCursorGone) return;
    resetLines();
    setRestarted(true);
  }, [lineCursorGone, resetLines]);
  return (
    <div className="stack">
      <h3>Destino de cada linha</h3>
      <p className="small muted">
        O motivo de uma linha não importada fica guardado a partir da última confirmação. As linhas de importações
        anteriores não mostram motivo.
      </p>
      {restarted && <Alert tone="info">A página pedida já não existe; a mostrar a primeira página.</Alert>}
      {batch.isPending && <p role="status">A carregar as linhas…</p>}
      {batch.isError && (
        <div className="alert alert--error" role="alert">
          Não foi possível carregar as linhas desta importação.
        </div>
      )}
      {batch.data && (
        <ul aria-label="Linhas da importação">
          {batch.data.records.map((r) => (
            <li key={r.id}>
              Linha {r.lineNumber} · {r.date ? formatDate(r.date, locale) : '—'} · {r.description ?? '—'} ·{' '}
              {r.amount ? amountText(r.amount, r.currency ?? batch.data.account?.currency ?? 'EUR', locale) : '—'}:{' '}
              {destinationText(r.destination)}
            </li>
          ))}
        </ul>
      )}
      {(paging.cursor || batch.data?.nextCursor) && (
        <div className="form-row" style={{ justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          {paging.cursor && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setRestarted(false);
                paging.reset();
              }}
            >
              ← Primeira página
            </button>
          )}
          {batch.data?.nextCursor && (
            <button
              type="button"
              onClick={() => {
                setRestarted(false);
                paging.goTo(batch.data?.nextCursor ?? null);
              }}
            >
              Próxima página →
            </button>
          )}
        </div>
      )}
      <button type="button" className="secondary" onClick={onClose}>
        Fechar linhas
      </button>
    </div>
  );
}
