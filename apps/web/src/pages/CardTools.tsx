import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CardSummary, type Category, type Transaction, type UnassignedMovement } from '../lib/api';
import { Alert, Button, ConfirmDialog, ErrorAlert, FormCard, MoneyField, SelectField, StaleDataAlert, TextField, useIsDirty } from '../ui';
import { formatDate, formatMoney, signOf, todayIso } from '../lib/format';
import { amountRule, toApiDecimal } from '../lib/amount';
import { useCursorPaging } from '../lib/use-cursor-paging';

/** One page of movements without a statement (DE-12): the cursor is the id of its last row. */
interface UnassignedPage {
  items: UnassignedMovement[];
  nextCursor: string | null;
}

/** Everything that can change when money moves on a card. */
function useCardRefresh(cardId: string) {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      ['statements', cardId],
      ['unassigned', cardId],
      ['cards'],
      ['accounts'],
      ['dashboard'],
      ['transactions'],
      ['calendar'],
      ['report-monthly'],
    ]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
}

const newKey = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** «Registar devolução» (decision C5-A): an amount returned to this card, optionally naming the purchase. */
export function CardRefundForm({ card, locale, onClose }: { card: CardSummary; locale: string; onClose: () => void }) {
  const refresh = useCardRefresh(card.id);
  // One key per opened form: sending it twice records the refund once.
  const [idempotencyKey] = useState(newKey);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [purchaseId, setPurchaseId] = useState('');
  const [search, setSearch] = useState('');
  // The key holds every filter the purchase query sends: a cursor from another date would skip the newest purchases.
  const purchasePaging = useCursorPaging(JSON.stringify([card.id, search, date]));
  const [done, setDone] = useState<{ linked: string; unidentified: string } | null>(null);

  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories/flat') });
  const purchases = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: ['transactions', 'card-purchases', card.id, search, date, purchasePaging.cursor],
    queryFn: () => {
      const q = new URLSearchParams({ kind: 'EXPENSE', accountId: card.accountId, limit: '50' });
      // The server offers only the purchases this refund can reach (bought by its date).
      if (date) q.set('purchasedTo', date);
      if (search) q.set('search', search);
      if (purchasePaging.cursor) q.set('cursor', purchasePaging.cursor);
      return api.get<{ items: Transaction[]; nextCursor: string | null }>(`/transactions?${q.toString()}`);
    },
  });
  const purchaseOptions = purchases.data?.items ?? [];
  // A purchase that left the page, the search or the date is dropped: the form must never send one the person no longer sees.
  const purchaseVisible = purchaseOptions.some((t) => t.id === purchaseId);
  useEffect(() => {
    if (purchaseId && !purchaseVisible) setPurchaseId('');
  }, [purchaseId, purchaseVisible]);

  const save = useMutation({
    mutationFn: () =>
      api.post<{ linked: string; unidentified: string }>('/transactions/card-refund', {
        cardId: card.id,
        categoryId,
        amount: toApiDecimal(amount, amountRule(card.currency)),
        date,
        description: description.trim(),
        purchaseTransactionId: purchaseId || undefined,
        idempotencyKey,
      }),
    onSuccess: (result) => {
      refresh();
      setDone(result);
    },
  });

  const dirty = useIsDirty([amount, date, categoryId, description, purchaseId, search]);

  if (done) {
    return (
      <div className="card" style={{ marginTop: 'var(--space-3)' }}>
        <Alert tone="info">
          Devolução registada.
          {signOf(done.linked) > 0 && ` Associados à compra: ${formatMoney(done.linked, card.currency, locale)}.`}
          {signOf(done.unidentified) > 0 &&
            ` Fica como receita por identificar: ${formatMoney(done.unidentified, card.currency, locale)}.`}
        </Alert>
        <Button variant="secondary" onClick={onClose}>
          Fechar
        </Button>
      </div>
    );
  }

  return (
    <FormCard dirty={dirty}
      title="Registar devolução"
      hint="Entra na fatura do ciclo da data. O que a fatura não usar fica como saldo a favor e passa para as seguintes."
      submitLabel="Registar devolução"
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onClose}
    >
      <div className="form-row">
        <MoneyField label={`Valor devolvido (${card.currency})`} currency={card.currency} value={amount} onChange={setAmount} required />
        <TextField label="Data" type="date" value={date} onChange={setDate} required />
        {categories.data && categories.isError && <StaleDataAlert />}
        <SelectField label="Categoria de receita" value={categoryId} onChange={setCategoryId} required>
          <option value="">Escolher…</option>
          {(categories.data ?? [])
            .filter((c) => c.parentId && c.type === 'INCOME')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
        </SelectField>
        <TextField label="Descrição" value={description} onChange={setDescription} required maxLength={200} />
        <div className="field">
          <input
            type="search"
            aria-label="Pesquisar compras"
            placeholder="Pesquisar por descrição…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ marginBottom: 'var(--space-2)' }}
          />
          {purchases.data && purchases.isError && <StaleDataAlert />}
          <SelectField
            label="Compra devolvida (opcional)"
            hint="Sem compra, o valor fica como receita por identificar. Se exceder o que a compra ainda aceita, o resto também."
            value={purchaseVisible ? purchaseId : ''}
            onChange={setPurchaseId}
          >
            <option value="">Não associar</option>
            {purchaseOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {formatDate(t.date, locale)} · {t.description} · {formatMoney(t.amount, t.currency, locale)}
              </option>
            ))}
          </SelectField>
          {(purchasePaging.cursor || purchases.data?.nextCursor) && (
            <div className="form-row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }}>
              {purchasePaging.cursor && (
                <button type="button" className="secondary small" onClick={() => purchasePaging.reset()}>
                  ← Primeira página
                </button>
              )}
              {purchases.data?.nextCursor && (
                <button type="button" className="secondary small" onClick={() => purchasePaging.goTo(purchases.data.nextCursor)}>
                  Próxima página →
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </FormCard>
  );
}

/** Older purchases and refunds no statement includes (decision C3-B): assigned one at a time. */
export function UnassignedMovements({ card, locale, writable }: { card: CardSummary; locale: string; writable: boolean }) {
  const refresh = useCardRefresh(card.id);
  const [asking, setAsking] = useState<UnassignedMovement | null>(null);
  const paging = useCursorPaging(card.id);
  const list = useQuery<UnassignedPage>({
    queryKey: ['unassigned', card.id, paging.cursor],
    queryFn: () => {
      const q = paging.cursor ? `?${new URLSearchParams({ cursor: paging.cursor }).toString()}` : '';
      return api.get<UnassignedPage>(`/cards/${card.id}/unassigned-movements${q}`);
    },
  });
  const assign = useMutation({
    mutationFn: (id: string) => api.post(`/cards/${card.id}/unassigned-movements/${id}/assign`),
    onSuccess: refresh,
  });
  const money = (value: string) => formatMoney(value, card.currency, locale);

  if (!list.data?.items.length && !paging.cursor) return list.isError ? <ErrorAlert error={list.error} /> : null;

  return (
    <section className="card" style={{ marginTop: 'var(--space-4)' }} aria-label="Movimentos sem fatura">
      <h3>Movimentos sem fatura</h3>
      <p className="small muted">
        Estão na dívida do cartão, mas em nenhuma fatura.
        {writable &&
          ' Confirme um de cada vez. Um valor recebido pode ser o pagamento de uma fatura e não uma devolução: nesse caso não o associe aqui.'}
      </p>
      <ErrorAlert error={assign.error} />
      <ul className="stack">
        {(list.data?.items ?? []).map((m) => (
          <li key={m.id}>
            <div className="spread">
              <span>
                {formatDate(m.date, locale)} · {m.description} ·{' '}
                <strong>
                  {m.kind === 'INCOME' ? 'recebido ' : ''}
                  {money(m.amount)}
                </strong>
              </span>
              {writable && (
                <Button variant="secondary" onClick={() => setAsking(m)} disabled={assign.isPending}>
                  Rever e associar
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {(paging.cursor || list.data?.nextCursor) && (
        <div className="form-row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }}>
          {paging.cursor && (
            <button type="button" className="secondary small" onClick={() => paging.reset()}>
              ← Primeira página
            </button>
          )}
          {list.data?.nextCursor && (
            <button type="button" className="secondary small" onClick={() => paging.goTo(list.data.nextCursor)}>
              Próxima página →
            </button>
          )}
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title={`Associar «${asking.description}» à fatura?`}
          confirmLabel="Associar à fatura"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            assign.mutate(asking.id);
            setAsking(null);
          }}
        >
          <p>
            Fatura com fecho a {formatDate(asking.preview.statementClosingDate, locale)}
            {asking.preview.createsStatement ? ' (será criada)' : ''}.
          </p>
          <ul>
            {asking.preview.changes.map((c) => (
              <li key={c.closingDate}>
                Fecho {formatDate(c.closingDate, locale)}: total {money(c.before.total)} → {money(c.after.total)}; em aberto{' '}
                {money(c.before.outstanding)} → {money(c.after.outstanding)}; saldo a favor a transitar{' '}
                {money(c.before.creditCarriedForward)} → {money(c.after.creditCarriedForward)}
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </section>
  );
}
