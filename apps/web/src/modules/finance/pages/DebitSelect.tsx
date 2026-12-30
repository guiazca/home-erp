import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Transaction } from '../../../lib/api';
import { formatDate, formatMoney } from '../../../lib/format';
import { Button } from '../../../ui';
import { useDebouncedValue } from '../../../lib/use-debounced-value';
import { queryKeys } from '../../../lib/query-keys';

/** Expenses in one currency that could be a bank debit, read page by page from the API (UI-008). */
export function useDebitOptions(currency: string) {
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  // One request per pause in typing, not per key (WEB-05-06).
  const debouncedSearch = useDebouncedValue(search, 300);

  // Which expenses can be a bank debit (currency, no reversals) is decided by the API, page by page:
  // filtering the page here would show «none» while the next page had some.
  const query = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: queryKeys.transactions.debitOptions(currency, debouncedSearch, cursor),
    queryFn: () => {
      const q = new URLSearchParams();
      q.set('kind', 'EXPENSE');
      q.set('currency', currency);
      q.set('excludeReversals', 'true');
      q.set('limit', '200');
      if (debouncedSearch) q.set('search', debouncedSearch);
      if (cursor) q.set('cursor', cursor);
      return api.get(`/finance/transactions?${q.toString()}`);
    },
  });

  const options = query.data?.items ?? [];
  const paging: DebitPaging = {
    currency,
    search,
    setSearch,
    cursor,
    setCursor,
    nextCursor: query.data?.nextCursor ?? null,
    loading: query.isLoading,
    failed: query.isError,
  };
  return { options, error: query.error, paging };
}

export interface DebitPaging {
  currency: string;
  search: string;
  setSearch: (s: string) => void;
  cursor: string | null;
  setCursor: (c: string | null) => void;
  nextCursor: string | null;
  loading: boolean;
  failed: boolean;
}

export function DebitSelect({
  id,
  label,
  value,
  onChange,
  options,
  locale,
  paging,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Transaction[];
  locale: string;
  paging: DebitPaging;
}) {
  const { t } = useTranslation('contracts');
  const { currency, search, setSearch, cursor, setCursor, nextCursor, loading, failed } = paging;
  // A choice that left the list (other page, other search, linked meanwhile) is
  // dropped: the screen must never send a debit the person no longer sees.
  const visible = options.some((tx) => tx.id === value);
  useEffect(() => {
    if (value && !visible) onChange('');
  }, [value, visible, onChange]);

  const go = (c: string | null) => {
    setCursor(c);
    onChange('');
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        type="search"
        aria-label={t('debit.search')}
        placeholder={t('debit.searchPlaceholder')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          go(null);
        }}
        style={{ marginBottom: 'var(--space-2)' }}
      />
      <select id={id} value={visible ? value : ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('debit.choose')}</option>
        {options.map((tx) => (
          <option key={tx.id} value={tx.id}>
            {formatDate(tx.date, locale)} · {tx.description} · {formatMoney(tx.amount, tx.currency, locale)}
          </option>
        ))}
      </select>
      {loading ? (
        <p className="small muted" role="status">
          {t('debit.loading')}
        </p>
      ) : failed ? (
        // WEB-05-06: «none» is only said when the request worked; a failure is not an empty result.
        <p className="small muted" role="alert">
          {t('debit.failed')}
        </p>
      ) : (
        options.length === 0 && (
          <p className="small muted" role="status">
            {cursor || nextCursor
              ? t('debit.noneOnPage', { currency })
              : search
                ? t('debit.noneMatches', { currency })
                : t('debit.none', { currency })}
          </p>
        )
      )}
      {(cursor || nextCursor) && (
        <div className="form-row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }}>
          {cursor && (
            <Button variant="secondary" className="small" onClick={() => go(null)}>
              {t('debit.firstPage')}
            </Button>
          )}
          {nextCursor && (
            <Button variant="secondary" className="small" onClick={() => go(nextCursor)}>
              {t('debit.nextPage')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
