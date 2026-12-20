import { ConfirmDialog, DecimalInput, ErrorAlert, UnsavedChangesGuard, useIsDirty } from '../ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type CardSummary, type Me, type Statement } from '../lib/api';
import { StatusBadge } from '../lib/StatusBadge';
import { PersonSelect } from '../lib/people';
import { STATEMENT_STATUS_LABELS, formatDate, formatMoney } from '../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../lib/amount';
import { CardRefundForm, UnassignedMovements } from './CardTools';
import { canWrite } from '../lib/permissions';
import { CardPaymentForm } from './CardPaymentForm';

export function CardsPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [refundCardId, setRefundCardId] = useState<string | null>(null);
  // Archived cards keep their debt payable, so paying is offered for them too.
  const [paying, setPaying] = useState<{ cardId: string; statementId?: string } | null>(null);

  const cardsQuery = useQuery<CardSummary[]>({
    queryKey: ['cards'],
    queryFn: () => api.get<CardSummary[]>('/cards'),
  });
  const { data: cards, isLoading } = cardsQuery;
  const accountsQuery = useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: () => api.get<Account[]>('/accounts'),
    select: (list) => list.filter((a) => a.status === 'ACTIVE'),
  });
  const { data: accounts } = accountsQuery;

  const [name, setName] = useState('');
  const [closingDay, setClosingDay] = useState('25');
  const [dueDay, setDueDay] = useState('8');
  const [creditLimit, setCreditLimit] = useState('');
  const [currency, setCurrency] = useState(me.preferences?.currency ?? me.household.baseCurrency);
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [holderPersonId, setHolder] = useState('');

  const create = useMutation({
    mutationFn: () =>
      api.post('/cards', {
        name,
        currency,
        closingDay: Number(closingDay),
        dueDay: Number(dueDay),
        creditLimit: creditLimit ? toApiDecimal(creditLimit, amountRule(currency)) : undefined,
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

  const dirty = useIsDirty([name, closingDay, dueDay, creditLimit, currency, paymentAccountId, holderPersonId]);
  if (isLoading) return <div className="empty">A carregar…</div>;

  return (
    <>
      <div className="page-header">
        <h1>Cartões</h1>
        {canWrite(me) && (
          <button onClick={() => setShowForm(!showForm)}>
            {showForm ? 'Cancelar' : 'Novo cartão'}
          </button>
        )}
      </div>

      {showForm && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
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
              <label htmlFor="c-currency">Moeda</label>
              <input
                id="c-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
                required
                pattern="[A-Za-z]{3}"
              />
            </div>
            <div className="field">
              <label htmlFor="c-limit">Limite</label>
              <DecimalInput
                id="c-limit"
                value={creditLimit}
                onChange={setCreditLimit}
                rule={amountRule(currency)}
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
        </>
      )}

      {accountsQuery.isError && (
        <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
          <ErrorAlert error={accountsQuery.error} />
        </div>
      )}
      {cardsQuery.isError ? (
        <div className="card">
          <ErrorAlert error={cardsQuery.error} />
        </div>
      ) : !cards || cards.length === 0 ? (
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

              <CardActions card={card} accounts={accounts ?? []} writable={canWrite(me)} />
              {canWrite(me) && (
                <button
                  className="secondary"
                  style={{ marginTop: 'var(--space-2)', marginRight: 'var(--space-2)' }}
                  onClick={() => setPaying(paying?.cardId === card.id ? null : { cardId: card.id })}
                  aria-expanded={paying?.cardId === card.id}
                >
                  Pagar cartão
                </button>
              )}
              {card.status === 'ACTIVE' && canWrite(me) && (
                <button
                  className="secondary"
                  style={{ marginTop: 'var(--space-2)' }}
                  onClick={() => setRefundCardId(refundCardId === card.id ? null : card.id)}
                  aria-expanded={refundCardId === card.id}
                >
                  Registar devolução
                </button>
              )}
              {paying?.cardId === card.id && (
                <CardPaymentForm
                  key={paying.statementId ?? 'oldest'}
                  card={card}
                  accounts={accounts ?? []}
                  locale={locale}
                  initialStatementId={paying.statementId}
                  onDone={() => setPaying(null)}
                  onCancel={() => setPaying(null)}
                />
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
                  <StatementList
                    card={card}
                    locale={locale}
                    writable={canWrite(me)}
                    onPay={(statementId) => setPaying({ cardId: card.id, statementId })}
                  />
                  <UnassignedMovements card={card} locale={locale} writable={canWrite(me)} />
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

function CardActions({ card, accounts, writable }: { card: CardSummary; accounts: Account[]; writable: boolean }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(card.name);
  const [storedLimit] = useState(() => amountFieldText(card.creditLimit, card.currency));
  const [limit, setLimit] = useState(storedLimit);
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
        creditLimit: limit.trim() ? toApiDecimal(limit, amountRule(card.currency), storedLimit) : null,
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

  const dirty = useIsDirty([name, limit, holder, paymentAccountId]);
  if (!writable) return null;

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
        <>
          <UnsavedChangesGuard dirty={dirty} />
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
              <DecimalInput
                id={`cl-${card.id}`}
                value={limit}
                onChange={setLimit}
                rule={amountRule(card.currency)}
                prefilled={storedLimit}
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
        </>
      )}
    </div>
  );
}
