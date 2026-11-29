import { useQuery } from '@tanstack/react-query';
import { api, type PreviewRecord } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';

type PastLine = PreviewRecord & {
  destination: { imported: boolean; transaction: { id: string; status: string } | null };
};
interface PastBatch {
  account: { currency: string } | null;
  records: PastLine[];
}

const destinationText = ({ imported, transaction }: PastLine['destination']): string => {
  if (!imported) return 'Não importada';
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
  const batch = useQuery<PastBatch>({
    queryKey: ['imports', batchId, 'lines'],
    queryFn: () => api.get<PastBatch>(`/imports/${batchId}/preview`),
  });
  return (
    <div className="stack">
      <h3>Destino de cada linha</h3>
      <p className="small muted">O motivo de uma linha não ter sido importada não fica guardado.</p>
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
      <button type="button" className="secondary" onClick={onClose}>
        Fechar linhas
      </button>
    </div>
  );
}
