import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type CardSummary, type Category, type Transaction, type UnassignedMovement } from '../../../lib/api';
import { useInvalidate } from '../../../lib/use-invalidate';
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorAlert,
  FormCard,
  MoneyField,
  SelectField,
  StaleDataAlert,
  TextField,
  useIsDirty,
} from '../../../ui';
import { formatDate, formatMoney, signOf, todayIso } from '../../../lib/format';
import { amountRule, toApiDecimal } from '../../../lib/amount';
import { useCursorPaging } from '../../../lib/use-cursor-paging';
import { generateIdempotencyKey } from '../../../lib/idempotency';
import { queryKeys } from '../../../lib/query-keys';

/** One page of movements without a statement (DE-12): the cursor is the id of its last row. */
interface UnassignedPage {
  items: UnassignedMovement[];
  nextCursor: string | null;
}

/** Everything that can change when money moves on a card. */
function useCardRefresh(cardId: string) {
  return useInvalidate([
    queryKeys.statements.ofCard(cardId),
    queryKeys.unassigned.ofCard(cardId),
    queryKeys.cards.all,
    queryKeys.accounts.all,
    queryKeys.dashboard.all,
    queryKeys.transactions.all,
    queryKeys.calendar.all,
    queryKeys.reportMonthly.all,
    queryKeys.budget.all,
  ]);
}

/** «Registar devolução» (decision C5-A): an amount returned to this card, optionally naming the purchase. */
export function CardRefundForm({ card, locale, onClose }: { card: CardSummary; locale: string; onClose: () => void }) {
  const { t } = useTranslation('cards');
  const refresh = useCardRefresh(card.id);
  // One key per opened form: sending it twice records the refund once.
  const [idempotencyKey] = useState(generateIdempotencyKey);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [purchaseId, setPurchaseId] = useState('');
  const [search, setSearch] = useState('');
  // The key holds every filter the purchase query sends: a cursor from another date would skip the newest purchases.
  const purchasePaging = useCursorPaging(JSON.stringify([card.id, search, date]));
  const [done, setDone] = useState<{ linked: string; unidentified: string } | null>(null);

  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  const purchases = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: queryKeys.transactions.cardPurchases.list(card.id, search, date, purchasePaging.cursor),
    queryFn: () => {
      const q = new URLSearchParams({ kind: 'EXPENSE', accountId: card.accountId, limit: '50' });
      // The server offers only the purchases this refund can reach (bought by its date).
      if (date) q.set('purchasedTo', date);
      if (search) q.set('search', search);
      if (purchasePaging.cursor) q.set('cursor', purchasePaging.cursor);
      return api.get<{ items: Transaction[]; nextCursor: string | null }>(`/finance/transactions?${q.toString()}`);
    },
  });
  const purchaseOptions = purchases.data?.items ?? [];
  // A purchase that left the page, the search or the date is dropped: the form must never send one the person no longer sees.
  const purchaseVisible = purchaseOptions.some((p) => p.id === purchaseId);
  useEffect(() => {
    if (purchaseId && !purchaseVisible) setPurchaseId('');
  }, [purchaseId, purchaseVisible]);

  const save = useMutation({
    mutationFn: () =>
      api.post<{ linked: string; unidentified: string }>('/finance/transactions/card-refund', {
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
          {t('tools.refund.done')}
          {signOf(done.linked) > 0 && t('tools.refund.linked', { amount: formatMoney(done.linked, card.currency, locale) })}
          {signOf(done.unidentified) > 0 &&
            t('tools.refund.unidentified', { amount: formatMoney(done.unidentified, card.currency, locale) })}
        </Alert>
        <Button variant="secondary" onClick={onClose}>
          {t('tools.close')}
        </Button>
      </div>
    );
  }

  return (
    <FormCard
      dirty={dirty}
      title={t('tools.refund.title')}
      hint={t('tools.refund.hint')}
      submitLabel={t('tools.refund.submit')}
      pending={save.isPending}
      error={save.error}
      focusOnMount
      onSubmit={() => save.mutate()}
      onCancel={onClose}
    >
      <div className="form-row">
        <MoneyField
          label={t('tools.refund.amount', { currency: card.currency })}
          currency={card.currency}
          value={amount}
          onChange={setAmount}
          required
        />
        <TextField label={t('tools.refund.date')} type="date" value={date} onChange={setDate} required />
        {categories.data && categories.isError && <StaleDataAlert />}
        <SelectField label={t('tools.refund.category')} value={categoryId} onChange={setCategoryId} required>
          <option value="">{t('tools.refund.choose')}</option>
          {(categories.data ?? [])
            .filter((c) => c.parentId && c.type === 'INCOME')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
        </SelectField>
        <TextField label={t('tools.refund.description')} value={description} onChange={setDescription} required maxLength={200} />
        <div className="field">
          <input
            type="search"
            aria-label={t('tools.refund.searchAria')}
            placeholder={t('tools.refund.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ marginBottom: 'var(--space-2)' }}
          />
          {purchases.data && purchases.isError && <StaleDataAlert />}
          <SelectField
            label={t('tools.refund.purchase')}
            hint={t('tools.refund.purchaseHint')}
            value={purchaseVisible ? purchaseId : ''}
            onChange={setPurchaseId}
          >
            <option value="">{t('tools.refund.noPurchase')}</option>
            {purchaseOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {formatDate(p.date, locale)} · {p.description} · {formatMoney(p.amount, p.currency, locale)}
              </option>
            ))}
          </SelectField>
          {(purchasePaging.cursor || purchases.data?.nextCursor) && (
            <div className="form-row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }}>
              {purchasePaging.cursor && (
                <button type="button" className="secondary small" onClick={() => purchasePaging.reset()}>
                  {t('tools.firstPage')}
                </button>
              )}
              {purchases.data?.nextCursor && (
                <button type="button" className="secondary small" onClick={() => purchasePaging.goTo(purchases.data.nextCursor)}>
                  {t('tools.nextPage')}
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
  const { t } = useTranslation('cards');
  const refresh = useCardRefresh(card.id);
  const [asking, setAsking] = useState<UnassignedMovement | null>(null);
  const paging = useCursorPaging(card.id);
  const list = useQuery<UnassignedPage>({
    queryKey: queryKeys.unassigned.list(card.id, paging.cursor),
    queryFn: () => {
      const q = paging.cursor ? `?${new URLSearchParams({ cursor: paging.cursor }).toString()}` : '';
      return api.get<UnassignedPage>(`/finance/cards/${card.id}/unassigned-movements${q}`);
    },
  });
  const assign = useMutation({
    mutationFn: (id: string) => api.post(`/finance/cards/${card.id}/unassigned-movements/${id}/assign`),
    onSuccess: refresh,
  });
  const money = (value: string) => formatMoney(value, card.currency, locale);

  if (!list.data?.items.length && !paging.cursor) return list.isError ? <ErrorAlert error={list.error} /> : null;

  return (
    <section className="card" style={{ marginTop: 'var(--space-4)' }} aria-label={t('tools.unassigned.title')}>
      <h3>{t('tools.unassigned.title')}</h3>
      <p className="small muted">
        {t('tools.unassigned.intro')}
        {writable && t('tools.unassigned.confirmOne')}
      </p>
      <ErrorAlert error={assign.error} />
      <ul className="stack">
        {(list.data?.items ?? []).map((m) => (
          <li key={m.id}>
            <div className="spread">
              <span>
                {formatDate(m.date, locale)} · {m.description} ·{' '}
                <strong>
                  {m.kind === 'INCOME' ? t('tools.unassigned.received') : ''}
                  {money(m.amount)}
                </strong>
              </span>
              {writable && (
                <Button variant="secondary" onClick={() => setAsking(m)} disabled={assign.isPending}>
                  {t('tools.unassigned.review')}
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
              {t('tools.firstPage')}
            </button>
          )}
          {list.data?.nextCursor && (
            <button type="button" className="secondary small" onClick={() => paging.goTo(list.data.nextCursor)}>
              {t('tools.nextPage')}
            </button>
          )}
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title={t('tools.unassigned.askTitle', { description: asking.description })}
          confirmLabel={t('tools.unassigned.assign')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            assign.mutate(asking.id);
            setAsking(null);
          }}
        >
          <p>
            {t('tools.unassigned.closing', { date: formatDate(asking.preview.statementClosingDate, locale) })}
            {asking.preview.createsStatement ? t('tools.unassigned.willCreate') : ''}.
          </p>
          <ul>
            {asking.preview.changes.map((c) => (
              <li key={c.closingDate}>
                {t('tools.unassigned.change', {
                  date: formatDate(c.closingDate, locale),
                  totalBefore: money(c.before.total),
                  totalAfter: money(c.after.total),
                  outstandingBefore: money(c.before.outstanding),
                  outstandingAfter: money(c.after.outstanding),
                  creditBefore: money(c.before.creditCarriedForward),
                  creditAfter: money(c.after.creditCarriedForward),
                })}
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </section>
  );
}
