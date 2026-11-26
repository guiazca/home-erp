import { ConfirmDialog } from '../ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type CardSummary, type Me, type Statement } from '../lib/api';
import { StatusBadge } from '../lib/StatusBadge';
import { PersonSelect } from '../lib/people';
import { STATEMENT_STATUS_LABELS, formatDate, formatMoney, todayIso, dec } from '../lib/format';
import { CardRefundForm, UnassignedMovements } from './CardTools';

export function CardsPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [refundCardId, setRefundCardId] = useState<string | null>(null);

  const { data: cards, isLoading } = useQuery<CardSummary[]>({
    queryKey: ['cards'],
    queryFn: () => api.get<CardSummary[]>('/cards'),
  });
  const { data: accounts } = useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: () => api.get<Account[]>('/accounts'),
    select: (list) => list.filter((a) => a.status === 'ACTIVE'),
  });

  const [name, setName] = useState('');
  const [closingDay, setClosingDay] = useState('25');
  const [dueDay, setDueDay] = useState('8');
  const [creditLimit, setCreditLimit] = useState('');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [holderPersonId, setHolder] = useState('');

  const create = useMutation({
    mutationFn: () =>
      api.post('/cards', {
        name,
        currency: me.household.baseCurrency,
        closingDay: Number(closingDay),
        dueDay: Number(dueDay),
        creditLimit: creditLimit ? dec(creditLimit) : undefined,
        paymentAccountId: paymentAccountId || undefined,
        holderPersonId: holderPersonId || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cards'] });
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
      setName('');
    },
  });

  const error = create.error instanceof ApiError ? create.error.problem : null;

  if (isLoading) return <div className="empty">A carregar…</div>;

  return (
    <>
      <div className="page-header">
        <h1>Cartões</h1>
        <button onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Cancelar' : 'Novo cartão'}
        </button>
      </div>

      {showForm && (
        <form
          className="card"
          style={{ marginBottom: 'var(--space-5)' }}
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          {error && (
            <div className="alert alert--error" role="alert">
              {error.detail ?? error.title}
            </div>
          )}
          <div className="form-row">
            <div className="field">
              <label htmlFor="c-name">Nome</label>
              <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="c-closing">Dia de fecho</label>
              <input
                id="c-closing"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="c-due">Dia de vencimento</label>
              <input
                id="c-due"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="c-limit">Limite</label>
              <input
                id="c-limit"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                inputMode="decimal"
                pattern="\d+([.,]\d{1,2})?"
                placeholder="Opcional"
              />
            </div>
            <PersonSelect label="Titular" value={holderPersonId} onChange={setHolder} />
            <div className="field">
              <label htmlFor="c-payacc">Conta de pagamento</label>
              <select
                id="c-payacc"
                value={paymentAccountId}
                onChange={(e) => setPaymentAccountId(e.target.value)}
              >
                <option value="">Nenhuma</option>
                {accounts
                  ?.filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <button type="submit" disabled={create.isPending}>
            {create.isPending ? 'A criar…' : 'Criar cartão'}
          </button>
        </form>
      )}

      {!cards || cards.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há cartões.</p>
          <p className="small">Crie um para registar compras e acompanhar faturas.</p>
        </div>
      ) : (
        <div className="stack">
          {cards.map((card) => (
            <section className={`card${card.status !== 'ACTIVE' ? ' card--archived' : ''}`} key={card.id}>
              <div className="spread">
                <div>
                  <h2 style={{ margin: 0 }}>
                    {card.name} <StatusBadge status={card.status} masculine />
                  </h2>
                  <span className="small muted">
                    Fecha dia {card.closingDay} · vence dia {card.dueDay} · {card.currency}
                  </span>
                </div>
                <button
                  className="secondary"
                  onClick={() => setOpenCardId(openCardId === card.id ? null : card.id)}
                  aria-expanded={openCardId === card.id}
                >
                  {openCardId === card.id ? 'Fechar faturas' : 'Ver faturas'}
                </button>
              </div>

              <CardActions card={card} accounts={accounts ?? []} />
              {card.status === 'ACTIVE' && (
                <button
                  className="secondary"
                  style={{ marginTop: 'var(--space-2)' }}
                  onClick={() => setRefundCardId(refundCardId === card.id ? null : card.id)}
                  aria-expanded={refundCardId === card.id}
                >
                  Registar devolução
                </button>
              )}
              {refundCardId === card.id && (
                <CardRefundForm card={card} locale={locale} onClose={() => setRefundCardId(null)} />
              )}

              <div className="grid grid--stats" style={{ marginTop: 'var(--space-4)' }}>
                <div>
                  <div className="stat__label">Dívida atual</div>
                  <div className="stat__value negative">
                    {formatMoney(card.currentDebt, card.currency, locale)}
                  </div>
                </div>
                {Number(card.creditBalance) > 0 && (
                  <div>
                    <div className="stat__label">Saldo a favor</div>
                    <div className="stat__value positive">{formatMoney(card.creditBalance, card.currency, locale)}</div>
                    <div className="stat__hint">É usado nas faturas seguintes</div>
                  </div>
                )}
                {card.creditLimit && (
                  <>
                    <div>
                      <div className="stat__label">Limite</div>
                      <div className="stat__value">
                        {formatMoney(card.creditLimit, card.currency, locale)}
                      </div>
                    </div>
                    <div>
                      <div className="stat__label">Disponível</div>
                      <div className="stat__value positive">
                        {formatMoney(card.availableLimit ?? '0', card.currency, locale)}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {openCardId === card.id && (
                <>
                  <StatementList card={card} locale={locale} accounts={accounts ?? []} />
                  <UnassignedMovements card={card} locale={locale} />
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function StatementList({
  card,
  locale,
  accounts,
}: {
  card: CardSummary;
  locale: string;
  accounts: Account[];
}) {
  const queryClient = useQueryClient();
  const [payingId, setPayingId] = useState<string | null>(null);
  const [fromAccountId, setFromAccountId] = useState('');

  const { data: statements, isLoading } = useQuery<Statement[]>({
    queryKey: ['statements', card.id],
    queryFn: () => api.get<Statement[]>(`/cards/${card.id}/statements`),
  });

  const pay = useMutation({
    mutationFn: (statement: Statement) =>
      api.post('/transactions/card-payment', {
        cardId: card.id,
        fromAccountId,
        amount: statement.outstanding,
        date: todayIso(),
        statementId: statement.id,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['statements', card.id] });
      void queryClient.invalidateQueries({ queryKey: ['cards'] });
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      setPayingId(null);
    },
  });

  if (isLoading) return <p className="small muted">A carregar faturas…</p>;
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
              const outstanding = Number(s.outstanding);
              return (
                <tr key={s.id}>
                  <td className="muted">{formatDate(s.closingDate, locale)}</td>
                  <td className="muted">{formatDate(s.dueDate, locale)}</td>
                  <td className="num">
                    {formatMoney(s.totalAmount, s.currency, locale)}
                    {Number(s.creditApplied) > 0 && (
                      <div className="small muted">Saldo a favor usado: {formatMoney(s.creditApplied, s.currency, locale)}</div>
                    )}
                    {Number(s.creditCarriedForward) > 0 && (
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
                            : 'badge--neutral'
                      }`}
                    >
                      {STATEMENT_STATUS_LABELS[s.status] ?? s.status}
                    </span>
                  </td>
                  <td>
                    {outstanding > 0 && (
                      <button
                        className="secondary"
                        style={{ padding: '2px 8px' }}
                        onClick={() => setPayingId(payingId === s.id ? null : s.id)}
                      >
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

      {payingId && (
        <div className="card" style={{ marginTop: 'var(--space-3)' }}>
          <p className="small muted" style={{ marginTop: 0 }}>
            O pagamento da fatura liquida a dívida. Não é registado como nova despesa — a
            despesa já aconteceu na compra.
          </p>
          {pay.error instanceof ApiError && (
            <div className="alert alert--error" role="alert">{pay.error.problem.detail}</div>
          )}
          <div className="form-row">
            <div className="field">
              <label htmlFor="pay-acc">Pagar a partir de</label>
              <select
                id="pay-acc"
                value={fromAccountId}
                onChange={(e) => setFromAccountId(e.target.value)}
                required
              >
                <option value="">Escolher…</option>
                {accounts
                  .filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <button
            disabled={!fromAccountId || pay.isPending}
            onClick={() => {
              const statement = statements.find((s) => s.id === payingId);
              if (statement) pay.mutate(statement);
            }}
          >
            {pay.isPending ? 'A pagar…' : 'Confirmar pagamento'}
          </button>
        </div>
      )}
    </div>
  );
}

function CardActions({ card, accounts }: { card: CardSummary; accounts: Account[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(card.name);
  const [limit, setLimit] = useState(editableAmount(card.creditLimit));
  const [holder, setHolder] = useState(card.holderPersonId ?? '');
  const [paymentAccountId, setPaymentAccountId] = useState(card.paymentAccount?.id ?? '');
  const archived = card.status !== 'ACTIVE';

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['cards'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/cards/${card.id}`, {
        name: name.trim(),
        creditLimit: limit.trim() ? dec(limit) : null,
        paymentAccountId: paymentAccountId || null,
        ...(holder !== (card.holderPersonId ?? '') ? { holderPersonId: holder || null } : {}),
      }),
    onSuccess: () => {
      refresh();
      setEditing(false);
    },
  });
  const toggle = useMutation({
    mutationFn: () => api.post(`/cards/${card.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: refresh,
  });

  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={archived ? `Reativar o cartão "${card.name}"?` : `Arquivar o cartão "${card.name}"?`}
      confirmLabel={archived ? 'Reativar' : 'Arquivar'}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      <p>{archived ? 'Volta a aceitar compras.' : 'Deixa de aceitar novas compras. Faturas, parcelas e pagamentos mantêm-se e a dívida em aberto continua a poder ser paga; pode reativá-lo quando quiser.'}</p>
    </ConfirmDialog>
  );

  const err = save.error ?? toggle.error;
  const problem = err instanceof ApiError ? err.problem : null;

  return (
    <div style={{ marginTop: 'var(--space-3)' }}>
      {confirmation}
      {problem && (
        <div className="alert alert--error" role="alert">
          {problem.detail ?? problem.title}
        </div>
      )}
      <button className="secondary" onClick={() => setEditing(!editing)} aria-expanded={editing}>
        {editing ? 'Cancelar edição' : 'Editar'}
      </button>{' '}
      <button className="secondary" onClick={onToggle} disabled={toggle.isPending}>
        {archived ? 'Reativar' : 'Arquivar'}
      </button>

      {editing && (
        <form
          style={{ marginTop: 'var(--space-3)' }}
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="form-row">
            <div className="field">
              <label htmlFor={`cn-${card.id}`}>Nome</label>
              <input id={`cn-${card.id}`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
            </div>
            <div className="field">
              <label htmlFor={`cl-${card.id}`}>Limite</label>
              <input
                id={`cl-${card.id}`}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                inputMode="decimal"
                pattern="\d+([.,]\d{1,2})?"
                placeholder="Sem limite"
              />
            </div>
            <div className="field">
              <label htmlFor={`cp-${card.id}`}>Conta de pagamento</label>
              <select id={`cp-${card.id}`} value={paymentAccountId} onChange={(e) => setPaymentAccountId(e.target.value)}>
                <option value="">Nenhuma</option>
                {card.paymentAccount && !accounts.some((a) => a.id === card.paymentAccount?.id) && (
                  <option value={card.paymentAccount.id}>{card.paymentAccount.name} (arquivada)</option>
                )}
                {accounts
                  .filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
            <PersonSelect label="Titular" value={holder} onChange={setHolder} />
          </div>
          <p className="small muted">
            Moeda e dias de fecho/vencimento não se alteram: as faturas e compras já registadas
            mantêm as suas datas e valores. O limite só afeta o disponível.
          </p>
          <button type="submit" disabled={save.isPending || !name.trim()}>
            {save.isPending ? 'A guardar…' : 'Guardar'}
          </button>
        </form>
      )}
    </div>
  );
}

/** "1000.000000" → "1000.00" (sem tocar em casas decimais significativas). */
function editableAmount(value: string | null): string {
  if (!value) return '';
  const [int = '', frac = ''] = value.split('.');
  return `${int}.${frac.replace(/0+$/, '').padEnd(2, '0')}`;
}
