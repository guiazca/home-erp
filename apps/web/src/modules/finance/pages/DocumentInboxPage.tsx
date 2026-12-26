import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Category, type CardSummary, type Me } from '../../../lib/api';
import { formatDate, formatMoney } from '../../../lib/format';
import { canWrite } from '../../../lib/permissions';
import { Button, EmptyState, ErrorAlert, Loading, SelectField } from '../../../ui';

/**
 * Pilha de documentos por rever (#231, ADR-0037 e ADR-0038). Aprovar cria uma despesa com
 * a conta ou o cartão e a categoria escolhidos aqui; rejeitar só retira o documento da pilha.
 * O servidor decide tudo; este ecrã só mostra e envia a escolha.
 */

export interface DocumentInboxItem {
  id: string;
  documentType: string;
  documentDate: string;
  documentNumber: string;
  issuerNif: string;
  grossTotal: string;
  warnings: string[];
  createdAt: string;
}

/** The Portuguese tax QR gives its totals in euros. The API refuses any other currency or destination. */
const DOCUMENT_CURRENCY = 'EUR';

interface InboxPage {
  items: DocumentInboxItem[];
  nextCursor: string | null;
}

export function DocumentInboxPage({ me }: { me: Me }) {
  const { t } = useTranslation('documents');
  const pages = useInfiniteQuery({
    queryKey: ['document-inbox'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<InboxPage>(pageParam ? `/finance/documents/inbox?cursor=${encodeURIComponent(pageParam)}` : '/finance/documents/inbox'),
    getNextPageParam: (last) => last.nextCursor,
  });
  const accounts = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/finance/accounts') });
  const cards = useQuery<CardSummary[]>({ queryKey: ['cards'], queryFn: () => api.get<CardSummary[]>('/finance/cards') });
  const categories = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });

  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const writable = canWrite(me);

  return (
    <section>
      <h1>{t('title')}</h1>
      <p className="muted small flush">{t('intro')}</p>
      {pages.isError && <ErrorAlert error={pages.error} />}
      {pages.isPending && <Loading label={t('loading')} />}
      {pages.isSuccess && items.length === 0 && <EmptyState title={t('empty')} />}
      <ul className="inbox-list">
        {items.map((item) => (
          <DocumentRow
            key={item.id}
            item={item}
            writable={writable}
            accounts={(accounts.data ?? []).filter((a) => a.currency === DOCUMENT_CURRENCY)}
            cards={(cards.data ?? []).filter((c) => c.currency === DOCUMENT_CURRENCY)}
            categories={(categories.data ?? []).filter((c) => c.type === 'EXPENSE')}
            locale={me.household.locale}
          />
        ))}
      </ul>
      {pages.hasNextPage && (
        <Button variant="secondary" onClick={() => void pages.fetchNextPage()} busy={pages.isFetchingNextPage} busyLabel={t('loading')}>
          {t('loadMore')}
        </Button>
      )}
    </section>
  );
}

function DocumentRow({
  item,
  writable,
  accounts,
  cards,
  categories,
  locale,
}: {
  item: DocumentInboxItem;
  writable: boolean;
  accounts: Account[];
  cards: CardSummary[];
  categories: Category[];
  locale: string;
}) {
  const { t } = useTranslation('documents');
  const queryClient = useQueryClient();
  const [target, setTarget] = useState(''); // "account:<id>" ou "card:<id>"
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState<unknown>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['document-inbox'] });
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
  };

  const approve = useMutation({
    mutationFn: () => {
      const [kind, id] = target.split(':');
      return api.post(`/finance/documents/inbox/${item.id}/approve`, {
        ...(kind === 'account' ? { accountId: id } : { cardId: id }),
        categoryId,
        currency: DOCUMENT_CURRENCY,
      });
    },
    onSuccess: () => {
      setError(null);
      refresh();
    },
    onError: (e) => setError(e),
  });

  const reject = useMutation({
    mutationFn: () => api.post(`/finance/documents/inbox/${item.id}/reject`),
    onSuccess: () => {
      setError(null);
      refresh();
    },
    onError: (e) => setError(e),
  });

  const busy = approve.isPending || reject.isPending;
  const ready = target !== '' && categoryId !== '';

  return (
    <li className="inbox-item">
      <h2>
        {item.documentType} {item.documentNumber}
      </h2>
      <p className="flush">
        {t('item.meta', {
          date: formatDate(item.documentDate, locale),
          nif: item.issuerNif,
          total: formatMoney(item.grossTotal, DOCUMENT_CURRENCY, locale),
        })}
      </p>
      {item.warnings.length > 0 && (
        <ul>
          {item.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {error !== null && <ErrorAlert error={error} />}
      {writable && (
        <div className="inbox-item__actions">
          <SelectField
            label={t('item.accountOrCard')}
            value={target}
            onChange={setTarget}
            hint={t('item.currencyHint', { currency: DOCUMENT_CURRENCY })}
          >
            <option value="">{t('item.choose')}</option>
            {accounts.map((a) => (
              <option key={a.id} value={`account:${a.id}`}>
                {t('item.account', { name: a.name })}
              </option>
            ))}
            {cards.map((c) => (
              <option key={c.id} value={`card:${c.id}`}>
                {t('item.card', { name: c.name })}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('item.category')} value={categoryId} onChange={setCategoryId}>
            <option value="">{t('item.choose')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <Button onClick={() => approve.mutate()} disabled={!ready || busy} busy={approve.isPending} busyLabel={t('item.saving')}>
            {t('item.approve')}
          </Button>
          <Button variant="secondary" onClick={() => reject.mutate()} disabled={busy} busy={reject.isPending} busyLabel={t('item.saving')}>
            {t('item.reject')}
          </Button>
        </div>
      )}
    </li>
  );
}
