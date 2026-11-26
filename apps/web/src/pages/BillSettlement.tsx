import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type BillSettlementDetail } from '../lib/api';
import { Alert, Button, ConfirmDialog, ErrorAlert, MoneyField } from '../ui';
import { dec, formatDate, formatMoney } from '../lib/format';

const KIND_LABELS = { REDUCTION: 'Fatura reduzida', REOPENED: 'Volta a estar em dívida' } as const;
type Kind = keyof typeof KIND_LABELS;

/**
 * Money returned on a paid bill (decision C7-C). Until a person says what it
 * was, the bill stays paid and no new debt is shown.
 */
export function BillSettlement({ billId, locale }: { billId: string; locale: string }) {
  const queryClient = useQueryClient();
  // null = untouched: the whole pending amount.
  const [typed, setTyped] = useState<string | null>(null);
  const [asking, setAsking] = useState<Kind | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const query = useQuery<BillSettlementDetail>({
    queryKey: ['bill-settlement', billId],
    queryFn: () => api.get<BillSettlementDetail>(`/bills/${billId}/settlement`),
  });

  const refresh = () => {
    setTyped(null);
    for (const key of ['bill-settlement', 'contract-audit', 'bill-history', 'calendar', 'inbox', 'inbox-counts']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
  const decide = useMutation({
    mutationFn: (v: { kind: Kind; amount: string }) => api.post(`/bills/${billId}/adjustments`, v),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: (v: { id: string; reason: string }) =>
      api.post(`/bills/${billId}/adjustments/${v.id}/revoke`, { reason: v.reason }),
    onSuccess: refresh,
  });

  const s = query.data;
  if (!s) return <ErrorAlert error={query.error} />;
  const pending = Number(s.pending) > 0;
  if (!pending && s.adjustments.length === 0) return null;
  const money = (v: string) => formatMoney(v, s.currency, locale);
  const amount = typed ?? s.pending.replace(/(\.\d\d)0+$/, '$1');

  return (
    <section className="card stack" aria-label="Valores devolvidos nesta fatura">
      <ErrorAlert error={decide.error ?? revoke.error} />
      {pending && (
        <>
          <Alert tone="warning">
            <strong>Regularização pendente.</strong> Foram devolvidos {money(s.pending)} desta fatura. Até indicar o que
            aconteceu, a fatura conta como estava e nenhuma dívida nova é assumida.
          </Alert>
          <MoneyField
            label={`Valor a regularizar (${s.currency})`}
            hint="Pode regularizar em partes."
            value={amount}
            onChange={setTyped}
          />
          <div className="row">
            <Button variant="secondary" disabled={!amount.trim() || decide.isPending} onClick={() => setAsking('REDUCTION')}>
              O fornecedor reduziu a fatura
            </Button>
            <Button variant="secondary" disabled={!amount.trim() || decide.isPending} onClick={() => setAsking('REOPENED')}>
              O valor volta a estar em dívida
            </Button>
          </div>
        </>
      )}
      {s.adjustments.length > 0 && (
        <ul className="stack">
          {s.adjustments.map((a) => (
            <li key={a.id} className="spread">
              <span className="small">
                {formatDate(a.createdAt.slice(0, 10), locale)} · {KIND_LABELS[a.kind]} · {money(a.amount)}
                {a.revokedAt ? ` · Anulada: ${a.revokeReason}` : ''}
              </span>
              {!a.revokedAt && (
                <Button
                  variant="secondary"
                  onClick={() => setRevoking(a.id)}
                  aria-label={`Anular a decisão «${KIND_LABELS[a.kind]}» de ${money(a.amount)}`}
                >
                  Anular
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <ConfirmDialog
          title={asking === 'REDUCTION' ? 'A fatura foi reduzida?' : 'O valor volta a estar em dívida?'}
          confirmLabel="Confirmar"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            decide.mutate({ kind: asking, amount: dec(amount) });
            setAsking(null);
          }}
        >
          <p>
            {asking === 'REDUCTION'
              ? `O fornecedor faturou menos ${amount} ${s.currency}. A fatura passa a contar por esse valor a menos e nada fica em dívida. O total emitido não é alterado.`
              : `O pagamento de ${amount} ${s.currency} foi devolvido e a fatura continua a pedir esse valor, que pode ficar vencido.`}
          </p>
        </ConfirmDialog>
      )}
      {revoking && (
        <ConfirmDialog
          title="Anular esta decisão?"
          confirmLabel="Anular decisão"
          reasonLabel="Motivo"
          onCancel={() => setRevoking(null)}
          onConfirm={(reason) => {
            revoke.mutate({ id: revoking, reason });
            setRevoking(null);
          }}
        >
          <p>O valor volta a ficar com regularização pendente. A decisão fica no histórico.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
