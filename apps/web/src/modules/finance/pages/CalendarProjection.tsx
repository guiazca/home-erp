import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Category } from '../../../lib/api';
import type { ContractItem } from '../../../lib/contracts';
import { monthRange, shiftMonth } from '../../../lib/calendar';
import { formatMonth, formatMoney } from '../../../lib/format';
import { personName, usePeople } from '../../../lib/people';
import { ErrorAlert } from '../../../ui';

interface ProjectionRowView {
  month: string;
  currency: string;
  personId: string | null;
  accountId: string | null;
  categoryId: string | null;
  contractId: string | null;
  planned: string;
  committed: string;
  realized: string;
  withoutAmount: number;
  forecastCount: number;
}

/**
 * Commitments of the next twelve months (issue #2), read from the server's projection.
 * Each currency is its own row group; amounts are never added across currencies.
 */
export function ProjectionSection({
  locale,
  month,
  personId,
  accountId,
}: {
  locale: string;
  month: string;
  personId: string;
  accountId: string;
}) {
  const { t } = useTranslation('calendar');
  const people = usePeople();
  const accounts = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/finance/accounts') });
  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/finance/categories/flat') });
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/finance/contracts') });
  const from = monthRange(month).from;
  const to = monthRange(shiftMonth(month, 11)).to;
  const params = new URLSearchParams({ from, to });
  if (personId) params.set('personId', personId);
  if (accountId) params.set('accountId', accountId);
  const projection = useQuery<{ rows: ProjectionRowView[] }>({
    queryKey: ['calendar', 'projection', from, to, personId, accountId],
    queryFn: () => api.get<{ rows: ProjectionRowView[] }>(`/finance/calendar/projection?${params.toString()}`),
  });
  const name = (list: { id: string; name: string }[] | undefined, id: string | null) =>
    id === null ? '—' : (list?.find((x) => x.id === id)?.name ?? '…');

  return (
    <section className="card" aria-label={t('projection.title')}>
      <h2 style={{ marginTop: 0 }}>{t('projection.title')}</h2>
      <p className="small muted">{t('projection.hint')}</p>
      {projection.isLoading && <p className="empty small">{t('projection.loading')}</p>}
      {projection.isError && <ErrorAlert error={projection.error} />}
      {projection.data?.rows?.length === 0 && <p className="empty small">{t('projection.empty')}</p>}
      {projection.data?.rows && projection.data.rows.length > 0 && (
        <table>
          <caption className="visually-hidden">{t('projection.title')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('projection.month')}</th>
              <th scope="col">{t('projection.currency')}</th>
              <th scope="col">{t('projection.person')}</th>
              <th scope="col">{t('projection.account')}</th>
              <th scope="col">{t('projection.category')}</th>
              <th scope="col">{t('projection.contract')}</th>
              <th scope="col">{t('projection.planned')}</th>
              <th scope="col">{t('projection.committed')}</th>
              <th scope="col">{t('projection.realized')}</th>
            </tr>
          </thead>
          <tbody>
            {projection.data.rows.map((r, i) => (
              <tr key={`${r.month}-${r.currency}-${i}`}>
                <td>{formatMonth(r.month, locale)}</td>
                <td>{r.currency}</td>
                <td>{r.personId === null ? t('projection.household') : personName(people.data, r.personId)}</td>
                <td>{name(accounts.data, r.accountId)}</td>
                <td>{name(categories.data, r.categoryId)}</td>
                <td>{name(contracts.data, r.contractId)}</td>
                <td>{formatMoney(r.planned, r.currency, locale)}</td>
                <td>
                  {formatMoney(r.committed, r.currency, locale)}
                  {r.withoutAmount > 0 && (
                    <span className="small muted"> · {t('projection.withoutAmount', { count: r.withoutAmount })}</span>
                  )}
                </td>
                <td>{formatMoney(r.realized, r.currency, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
