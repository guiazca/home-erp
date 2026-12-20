import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Me } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../lib/amount';
import { hasValue, type RefundCandidate, type RefundCandidates, type RefundDetail, type RefundLinkRow } from '../lib/refunds';
import { canWrite } from '../lib/permissions';
import { Button, ConfirmDialog, DataTable, ErrorAlert, Loading, MoneyField, QueryState, StatCard, TextField, UnsavedChangesGuard, useIsDirty } from '../ui';

/** Queries whose figures change when a link is made or undone. */
const AFFECTED = ['refunds', 'refund-candidates', 'transactions', 'dashboard', 'report-monthly', 'report-annual', 'budget'];

/**
 * Refunds of one movement (ADR-0019). For a credit, the user may ask for
 * candidate expenses and say how much refunds each; nothing is filled in or
 * linked without an explicit action. For an expense: gross, refunds and net.
 */
export function RefundPanel({ me, transactionId, onClose }: { me: Me; transactionId: string; onClose: () => void }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [searching, setSearching] = useState(false);
  const [unlinking, setUnlinking] = useState<RefundLinkRow | null>(null);

  // The panel opens above the list: bring it, and the keyboard, to it.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'start' });
    panel.current?.focus({ preventScroll: true });
  }, []);

  const detail = useQuery<RefundDetail>({
    queryKey: ['refunds', transactionId],
    queryFn: () => api.get<RefundDetail>(`/transactions/${transactionId}/refunds`),
  });
  const refresh = () => {
    for (const key of AFFECTED) void queryClient.invalidateQueries({ queryKey: [key] });
  };
  const unlink = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.post(`/refunds/links/${v.id}/unlink`, { reason: v.reason }),
    onSuccess: refresh,
  });

  return (
    <section ref={panel} tabIndex={-1} className="card stack" aria-labelledby="refund-panel-title" style={{ marginBottom: 'var(--space-4)' }}>
      <div className="spread">
        <h2 id="refund-panel-title" style={{ margin: 0 }}>
          Reembolsos
        </h2>
        <Button variant="secondary" onClick={onClose}>
          Fechar
        </Button>
      </div>

      <QueryState query={detail}>
        {(d) => {
          const money = (v: string) => formatMoney(v, d.currency, locale);
          return (
            <>
              <p style={{ margin: 0 }}>
                <strong>{d.description}</strong> <span className="muted">· {formatDate(d.date, locale)}</span>
              </p>
              <div className="grid grid--stats">
                {d.role === 'CREDIT' ? (
                  <>
                    <StatCard label="Recebido" value={money(d.received)} />
                    <StatCard label="Identificado como reembolso" value={money(d.linked)} hint="Não conta como receita" />
                    <StatCard label="Por identificar" value={money(d.unidentified)} hint="Continua a contar como receita" />
                  </>
                ) : (
                  <>
                    <StatCard label="Despesa bruta" value={money(d.gross)} />
                    {hasValue(d.reversed) && <StatCard label="Estornos no cartão" value={money(d.reversed)} />}
                    <StatCard label="Reembolsos ligados" value={money(d.refunded)} />
                    <StatCard label="Despesa líquida" value={money(d.net)} />
                  </>
                )}
              </div>

              <ErrorAlert error={unlink.error} />
              {d.links.length === 0 ? (
                <p className="small muted" style={{ margin: 0 }}>
                  Ainda não há ligações.
                </p>
              ) : (
                <DataTable<RefundLinkRow>
                  caption="Ligações de reembolso, incluindo as desfeitas"
                  rows={d.links}
                  rowKey={(l) => l.id}
                  columns={[
                    {
                      header: d.role === 'CREDIT' ? 'Despesa' : 'Dinheiro recebido',
                      cell: (l) => (
                        <>
                          {l.other.description}
                          <div className="small muted">{formatDate(l.other.date, locale)}</div>
                          {l.active && l.beforePurchase && (
                            <div className="small negative">A devolução é anterior à compra: reveja esta ligação.</div>
                          )}
                        </>
                      ),
                    },
                    { header: 'Valor', numeric: true, cell: (l) => money(l.amount) },
                    {
                      header: 'Estado',
                      cell: (l) =>
                        l.active ? (
                          <span className="badge badge--positive">Ativa</span>
                        ) : (
                          <>
                            <span className="badge badge--neutral">Desfeita</span>
                            <div className="small muted">{l.unlinkReason}</div>
                          </>
                        ),
                    },
                    {
                      header: 'Ação',
                      cell: (l) =>
                        l.active && canWrite(me) ? (
                          <Button variant="secondary" onClick={() => setUnlinking(l)} aria-label={`Desfazer a ligação com ${l.other.description}`}>
                            Desfazer
                          </Button>
                        ) : (
                          '—'
                        ),
                    },
                  ]}
                />
              )}

              {d.role === 'CREDIT' && d.linkable && !searching && canWrite(me) && (
                <div>
                  <Button onClick={() => setSearching(true)}>Identificar como reembolso</Button>
                </div>
              )}
              {d.role === 'CREDIT' && d.linkable && searching && (
                <Distribution
                  creditId={d.transactionId}
                  unidentified={money(d.unidentified)}
                  locale={locale}
                  onDone={() => {
                    setSearching(false);
                    refresh();
                  }}
                  onCancel={() => setSearching(false)}
                />
              )}
              {d.role === 'EXPENSE' && (
                <p className="small muted" style={{ margin: 0 }}>
                  Para ligar um reembolso, abra a entrada de dinheiro e escolha «Identificar como reembolso».
                </p>
              )}
            </>
          );
        }}
      </QueryState>

      {unlinking && (
        <ConfirmDialog
          title="Desfazer esta ligação?"
          confirmLabel="Desfazer ligação"
          danger
          reasonLabel="Motivo"
          onCancel={() => setUnlinking(null)}
          onConfirm={(reason) => {
            const id = unlinking.id;
            setUnlinking(null);
            unlink.mutate({ id, reason });
          }}
        >
          <p>
            O valor volta a contar como receita e a despesa «{unlinking.other.description}» deixa de o abater. A ligação
            fica no histórico.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function Distribution({
  creditId,
  unidentified,
  locale,
  onDone,
  onCancel,
}: {
  creditId: string;
  unidentified: string;
  locale: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  // Chosen expenses stay listed even when a new search no longer returns them.
  const [chosen, setChosen] = useState<Record<string, RefundCandidate>>({});

  const candidates = useQuery<RefundCandidates>({
    queryKey: ['refund-candidates', creditId, search],
    queryFn: () =>
      api.get<RefundCandidates>(`/refunds/candidates?creditId=${creditId}${search ? `&search=${encodeURIComponent(search)}` : ''}`),
  });

  const setAmount = (item: RefundCandidate, value: string) => {
    setAmounts((a) => ({ ...a, [item.transactionId]: value }));
    setChosen((c) => ({ ...c, [item.transactionId]: item }));
  };
  const filled = Object.entries(amounts).filter(([, v]) => v.trim() !== '');

  const link = useMutation({
    mutationFn: () =>
      api.post('/refunds/links', {
        creditTransactionId: creditId,
        allocations: filled.map(([expenseTransactionId, amount]) => {
          const { currency, eligible } = chosen[expenseTransactionId]!;
          return { expenseTransactionId, amount: toApiDecimal(amount, amountRule(currency), amountFieldText(eligible, currency)) };
        }),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: onDone,
  });

  const listed = candidates.data?.items ?? [];
  const kept = filled.map(([id]) => chosen[id]!).filter((c) => c && !listed.some((l) => l.transactionId === c.transactionId));
  const rows = [...kept, ...listed];
  const planOf = (item: RefundCandidate) => rows.filter((r) => r.installment?.planId === item.installment?.planId);

  const dirty = useIsDirty([typed, search, JSON.stringify(amounts), note, JSON.stringify(chosen)]);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
    <form
      className="stack"
      aria-label="Identificar como reembolso"
      onSubmit={(e) => {
        e.preventDefault();
        if (filled.length > 0 && !link.isPending) link.mutate();
      }}
    >
      <p style={{ margin: 0 }}>
        Indique quanto deste dinheiro reembolsa cada despesa. Pode repartir por várias. Há <strong>{unidentified}</strong>{' '}
        por identificar; o que não indicar continua a contar como receita.
      </p>
      <div className="form-row">
        <TextField label="Procurar despesa pela descrição" value={typed} onChange={setTyped} maxLength={100} />
        <div className="field">
          <Button variant="secondary" onClick={() => setSearch(typed.trim())}>
            Procurar
          </Button>
        </div>
      </div>

      <ErrorAlert error={candidates.error} />
      {candidates.isLoading && <Loading />}
      {candidates.data && rows.length === 0 && (
        <p className="small muted">Sem despesas candidatas na mesma moeda. Experimente procurar pela descrição.</p>
      )}

      <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map((item) => {
          const money = (v: string) => formatMoney(v, item.currency, locale);
          const plan = item.installment ? planOf(item) : [];
          return (
            <li key={item.transactionId} className="form-row">
              <div>
                <strong>{item.description}</strong>
                <div className="small muted">
                  {formatDate(item.date, locale)} · bruto {money(item.gross)} · elegível {money(item.eligible)}
                </div>
                {item.reasons.length > 0 && <div className="small muted">Sugerida por: {item.reasons.join(', ')}</div>}
              </div>
              <MoneyField
                currency={item.currency}
                prefilled={amountFieldText(item.eligible, item.currency)}
                label={`Valor a associar a ${item.description}`}
                value={amounts[item.transactionId] ?? ''}
                onChange={(v) => setAmount(item, v)}
              />
              <div className="row">
                <Button
                  variant="secondary"
                  aria-label={`Preencher o elegível de ${item.description}`}
                  onClick={() => setAmount(item, amountFieldText(item.eligible, item.currency))}
                >
                  Preencher elegível
                </Button>
                {plan.length > 1 && plan[0]!.transactionId === item.transactionId && (
                  <Button variant="secondary" onClick={() => plan.forEach((p) => setAmount(p, amountFieldText(p.eligible, p.currency)))}>
                    Preencher as {plan.length} prestações
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {candidates.data?.truncated && <p className="small muted">Há mais despesas: procure pela descrição.</p>}

      <TextField label="Nota (opcional)" value={note} onChange={setNote} maxLength={500} />
      <ErrorAlert error={link.error} />
      <div className="row">
        <Button type="submit" busy={link.isPending} disabled={filled.length === 0}>
          Associar {filled.length > 0 ? `(${filled.length})` : ''}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
    </>
  );
}
