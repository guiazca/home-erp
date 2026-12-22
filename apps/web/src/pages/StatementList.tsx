import { ErrorAlert } from '../ui';
import { useQuery } from '@tanstack/react-query';
import { api, type CardSummary, type Statement } from '../lib/api';
import { STATEMENT_STATUS_LABELS, formatDate, formatMoney, signOf } from '../lib/format';

export function StatementList({
  card,
  locale,
  writable,
  onPay,
}: {
  card: CardSummary;
  locale: string;
  writable: boolean;
  onPay: (statementId: string) => void;
}) {
  const statementsQuery = useQuery<Statement[]>({
    queryKey: ['statements', card.id],
    queryFn: () => api.get<Statement[]>(`/cards/${card.id}/statements`),
  });
  const { data: statements, isLoading } = statementsQuery;

  if (isLoading) return <p className="small muted">A carregar faturas…</p>;
  if (statementsQuery.isError) return <ErrorAlert error={statementsQuery.error} />;
  if (!statements || statements.length === 0) {
    return <p className="empty small">Sem faturas. Registe uma compra neste cartão.</p>;
  }

  return (
    <div style={{ marginTop: 'var(--space-4)' }}>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Fecho</th>
              <th>Vencimento</th>
              <th className="num">Total</th>
              <th className="num">Pago</th>
              <th className="num">Em aberto</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {statements.map((s) => {
              const outstanding = signOf(s.outstanding);
              return (
                <tr key={s.id}>
                  <td className="muted">{formatDate(s.closingDate, locale)}</td>
                  <td className="muted">{formatDate(s.dueDate, locale)}</td>
                  <td className="num">
                    {formatMoney(s.totalAmount, s.currency, locale)}
                    {signOf(s.creditApplied) > 0 && (
                      <div className="small muted">Saldo a favor usado: {formatMoney(s.creditApplied, s.currency, locale)}</div>
                    )}
                    {signOf(s.creditCarriedForward) > 0 && (
                      <div className="small positive">A favor, a transitar: {formatMoney(s.creditCarriedForward, s.currency, locale)}</div>
                    )}
                  </td>
                  <td className="num">{formatMoney(s.paidAmount, s.currency, locale)}</td>
                  <td className="num">{formatMoney(s.outstanding, s.currency, locale)}</td>
                  <td>
                    <span
                      className={`badge ${
                        s.status === 'PAID'
                          ? 'badge--positive'
                          : s.status === 'PARTIALLY_PAID'
                            ? 'badge--warning'
                            : s.status === 'OVERDUE'
                              ? 'badge--negative'
                              : 'badge--neutral'
                      }`}
                    >
                      {STATEMENT_STATUS_LABELS[s.status] ?? s.status}
                    </span>
                  </td>
                  <td>
                    {writable && outstanding > 0 && (
                      <button className="secondary" style={{ padding: '2px 8px' }} onClick={() => onPay(s.id)}>
                        Pagar
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

    </div>
  );
}
