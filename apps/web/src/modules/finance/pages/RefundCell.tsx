import { type Transaction } from '../../../lib/api';
import { formatMoney } from '../../../lib/format';
import { hasValue } from '../../../lib/refunds';

/**
 * What the row says about refunds. A credit offers to be identified; an expense
 * shows the entry only once something is linked to it.
 */
export function RefundCell({ t, locale, writable, onOpen }: { t: Transaction; locale: string; writable: boolean; onOpen: () => void }) {
  const linked = hasValue(t.refundLinked);
  const seen = linked || t.refundHistory === true;
  if (t.kind !== 'INCOME' && !(t.kind === 'EXPENSE' && !t.reversalOfId && seen)) return null;
  // Starting a refund is a write; a read-only member may only open the ones already recorded.
  if (!seen && !writable) return null;
  const label = seen ? 'Ver reembolsos' : 'Reembolso…';
  return (
    <div style={{ marginTop: 'var(--space-2)' }}>
      {linked && (
        <div className="small muted">
          {t.kind === 'INCOME' ? 'Identificado: ' : 'Reembolsado: '}
          {formatMoney(t.refundLinked, t.currency, locale)}
        </div>
      )}
      <button
        type="button"
        className="secondary small"
        style={{ whiteSpace: 'nowrap' }}
        onClick={onOpen}
        aria-label={`${label.replace('…', '')} de ${t.description}`}
      >
        {label}
      </button>
    </div>
  );
}
