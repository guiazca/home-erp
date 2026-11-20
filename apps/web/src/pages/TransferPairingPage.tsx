import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Me, type PairSide, type TransferCandidates } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';

/**
 * Emparelhar transferências entre contas. O sistema só propõe; nada é ligado
 * sem confirmação. Ao confirmar, as duas transações originais ficam canceladas
 * (com histórico) e passa a existir uma única transferência, que não conta como
 * despesa nem como receita.
 */
export function TransferPairingPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery<TransferCandidates>({
    queryKey: ['transfer-candidates'],
    queryFn: () => api.get<TransferCandidates>('/transfers/candidates'),
  });
  const [error, setError] = useState<string | null>(null);

  const pair = useMutation({
    mutationFn: (v: { debit: string; credit: string }) =>
      api.post('/transfers/pair', { debitTransactionId: v.debit, creditTransactionId: v.credit }),
    onSuccess: () => {
      setError(null);
      for (const key of ['transfer-candidates', 'transactions', 'accounts', 'dashboard', 'report-monthly', 'report-balances']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (e) => setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'Erro ao emparelhar.'),
  });

  const side = (s: PairSide) => (
    <>
      <div>{s.description}</div>
      <div className="small muted">
        {formatDate(s.date, locale)} · {s.accountName}
      </div>
      <div className={Number(s.amount) < 0 ? 'negative' : 'positive'}>{formatMoney(s.amount, s.currency, locale)}</div>
    </>
  );

  return (
    <>
      <div className="page-header">
        <h1>Emparelhar transferências</h1>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Um débito numa conta e um crédito noutra que parecem a mesma transferência (últimos 60 dias). Confirme só os que
        forem mesmo transferências suas: deixam de contar como despesa e receita.
      </p>
      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      {isError && (
        <div className="alert alert--error" role="alert">
          Não foi possível carregar os candidatos.
        </div>
      )}
      {isLoading ? (
        <div className="empty">A carregar…</div>
      ) : !data || data.candidates.length === 0 ? (
        <div className="card empty">
          <p>Não há transferências por emparelhar.</p>
          <p className="small muted">{data?.crossCurrencyNote}</p>
        </div>
      ) : (
        <div className="stack">
          {data.candidates.map((c) => (
            <div className="card" key={`${c.debit.transactionId}-${c.credit.transactionId}`}>
              <div className="spread">
                <div>
                  {c.crossCurrency && <span className="badge badge--info">Câmbio · taxa efetiva {c.impliedRate?.replace(/0+$/, '')}</span>}{' '}
                  {c.ambiguous && <span className="badge badge--warning">Ambíguo: há mais do que um par possível</span>}
                </div>
              </div>
              <div className="grid grid--stats" style={{ marginTop: 'var(--space-3)' }}>
                <div>
                  <div className="stat__label">Saiu de</div>
                  {side(c.debit)}
                </div>
                <div>
                  <div className="stat__label">Entrou em</div>
                  {side(c.credit)}
                </div>
              </div>
              <button
                style={{ marginTop: 'var(--space-3)' }}
                disabled={pair.isPending}
                onClick={() => pair.mutate({ debit: c.debit.transactionId, credit: c.credit.transactionId })}
              >
                Confirmar: é uma transferência
              </button>
            </div>
          ))}
          <p className="small muted">{data.crossCurrencyNote}</p>
        </div>
      )}
    </>
  );
}
