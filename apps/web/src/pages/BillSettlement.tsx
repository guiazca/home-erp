import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type BillSettlementDetail } from '../lib/api';
import { Alert, Button, ConfirmDialog, ErrorAlert, MoneyField } from '../ui';
import { formatDate, formatMoney } from '../lib/format';
import { amountFieldText, amountRule, readField } from '../lib/amount';
import { useCanWrite } from '../lib/permissions';

const KIND_LABELS = { REDUCTION: 'Fatura reduzida', REOPENED: 'Volta a estar em dívida' } as const;
type Kind = keyof typeof KIND_LABELS;

/**
 * Money returned on a paid bill (decision C7-C). Until a person says what it
 * was, the bill stays paid and no new debt is shown.
 */
export function BillSettlement({ billId, locale }: { billId: string; locale: string }) {
  const queryClient = useQueryClient();
  const writable = useCanWrite();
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
    // 'bill-list' shows the settlement state on each row (UtilitiesPage), so it must be refreshed too.
    for (const key of ['bill-settlement', 'contract-audit', 'bill-history', 'bill-list', 'calendar', 'inbox', 'inbox-counts']) {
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
  const prefilled = amountFieldText(s.pending, s.currency);
  const amount = typed ?? prefilled;
  // These buttons are not a form submit: the field has to be checked here too.
  const reading = readField(amount, amountRule(s.currency), prefilled);

  return (
    <section className="card stack" aria-label="Valores devolvidos nesta fatura">
      <ErrorAlert error={decide.error ?? revoke.error} />
      {pending && (
        <>
          <Alert tone="warning">
            <strong>Regularização pendente.</strong> Foram devolvidos {money(s.pending)} desta fatura. Até indicar o que
            aconteceu, a fatura conta como estava e nenhuma dívida nova é assumida.
          </Alert>
          {writable && (
            <>
              <MoneyField
                currency={s.currency}
                prefilled={prefilled}
                label={`Valor a regularizar (${s.currency})`}
                hint="Pode regularizar em partes."
                value={amount}
                onChange={setTyped}
              />
              <div className="row">
                <Button variant="secondary" disabled={!reading.ok || decide.isPending} onClick={() => setAsking('REDUCTION')}>
                  O fornecedor reduziu a fatura
                </Button>
                <Button variant="secondary" disabled={!reading.ok || decide.isPending} onClick={() => setAsking('REOPENED')}>
                  O valor volta a estar em dívida
                </Button>
              </div>
            </>
          )}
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
              {!a.revokedAt && writable && (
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
      {asking && reading.ok && (
        <ConfirmDialog
          title={asking === 'REDUCTION' ? 'A fatura foi reduzida?' : 'O valor volta a estar em dívida?'}
          confirmLabel="Confirmar"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            decide.mutate({ kind: asking, amount: reading.value });
            setAsking(null);
          }}
        >
          <p>
            {asking === 'REDUCTION'
              ? `O fornecedor faturou menos ${money(reading.value)}. A fatura passa a contar por esse valor a menos e nada fica em dívida. O total emitido não é alterado.`
              : `O pagamento de ${money(reading.value)} foi devolvido e a fatura continua a pedir esse valor, que pode ficar vencido.`}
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
