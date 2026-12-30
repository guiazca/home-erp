import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type AnnualReport, type Category, type Me } from '../../../lib/api';
import { formatDate, formatMoney, formatRate, todayIso } from '../../../lib/format';
import { Alert, EmptyState, Loading, SelectField, StatCard, TextField } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Relatório anual. Totais por moeda original (sempre completos) e, à parte, o
 * resumo convertido para a moeda base só com taxas manuais válidas. Tudo vem
 * da API; este ecrã só apresenta.
 */
export function AnnualReportPage({ me }: { me: Me }) {
  const { t } = useTranslation('annualReport');
  const locale = me.household.locale;
  // eslint-disable-next-line no-restricted-syntax -- ano civil, não é montante
  const [year, setYear] = useState(() => Number(todayIso().slice(0, 4)));
  // Free-text draft so intermediate values ("", "2", "202") can be typed; the report year
  // only changes once the draft is a valid year.
  const [draft, setDraft] = useState(String(year));
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [currency, setCurrency] = useState('');
  const accounts = useQuery<Account[]>({ queryKey: queryKeys.accounts.all, queryFn: () => api.get<Account[]>('/finance/accounts') });
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  // Same views as the monthly report; without them it is the whole year.
  const views = new URLSearchParams({ year: String(year) });
  if (account) views.set('accountId', account);
  if (category) views.set('categoryId', category);
  if (currency) views.set('currency', currency);
  const { data, isLoading, isError } = useQuery<AnnualReport>({
    queryKey: queryKeys.reportAnnual.one(year, account, category, currency),
    queryFn: () => api.get<AnnualReport>(`/finance/reports/annual?${views.toString()}`),
  });
  // Currencies offered: the household's own, the base currency included.
  const currencies = [...new Set([me.household.baseCurrency, ...(accounts.data ?? []).map((a) => a.currency)])].sort();
  const base = (v: string) => formatMoney(v, data?.baseCurrency ?? me.household.baseCurrency, locale);
  // A source the person wrote is shown as written; only the system code gets a label.
  const sourceLabel = (source: string) => (source === 'manual' ? t('rateSource.manual') : source);

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <div className="card">
        <div className="annual-year">
          <SelectField label={t('account')} value={account} onChange={setAccount}>
            <option value="">{t('allAccounts')}</option>
            {(accounts.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('category')} value={category} onChange={setCategory}>
            <option value="">{t('allCategories')}</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('currency')} value={currency} onChange={setCurrency}>
            <option value="">{t('allCurrencies')}</option>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('year')}
            type="number"
            min={2000}
            max={2100}
            value={draft}
            // A draft that is not a valid year is dropped on leaving the field, so the field never shows a year the report does not.
            onBlur={() => setDraft(String(year))}
            onChange={(value) => {
              setDraft(value);
              // eslint-disable-next-line no-restricted-syntax -- valor de um campo de ano/inteiro, não é montante
              const n = Number(value);
              if (Number.isInteger(n) && n >= 2000 && n <= 2100) setYear(n);
            }}
          />
        </div>
        <div className="row annual-actions">
          <a className="button" href={`/api/v1/finance/reports/export/annual?${views.toString()}`} download>
            {t('downloadCsv')}
          </a>
        </div>
      </div>

      {isLoading && <Loading />}
      {isError && !data && <Alert>{t('loadError')}</Alert>}

      {data && (
        <div className="stack annual-results">
          {data.byCurrency.length === 0 && <EmptyState title={t('empty')} />}
          {data.byCurrency.map((c) => (
            <section className="card" key={c.currency}>
              <h2>{c.currency}</h2>
              <div className="grid grid--stats">
                <StatCard
                  label={t('income')}
                  value={formatMoney(c.income, c.currency, locale)}
                  tone="positive"
                  hint={
                    c.previousYear &&
                    t('previousYear', {
                      value: formatMoney(c.previousYear.income, c.currency, locale),
                    })
                  }
                />
                <StatCard label={t('grossExpenses')} value={formatMoney(c.grossExpenses, c.currency, locale)} />
                <StatCard label={t('refunds')} value={formatMoney(c.refunds, c.currency, locale)} />
                <StatCard
                  label={t('expenses')}
                  value={formatMoney(c.expenses, c.currency, locale)}
                  tone="negative"
                  hint={
                    c.previousYear &&
                    t('previousYear', {
                      value: formatMoney(c.previousYear.expenses, c.currency, locale),
                    })
                  }
                />
                <StatCard label={t('net')} value={formatMoney(c.net, c.currency, locale)} />
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('month')}</th>
                      <th className="num">{t('income')}</th>
                      <th className="num">{t('grossExpenses')}</th>
                      <th className="num">{t('refunds')}</th>
                      <th className="num">{t('expenses')}</th>
                      <th className="num">{t('net')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.months.map((m) => (
                      <tr key={m.month}>
                        <td>{t(`months.${m.month}`)}</td>
                        <td className="num">{formatMoney(m.income, c.currency, locale)}</td>
                        <td className="num">{formatMoney(m.grossExpenses, c.currency, locale)}</td>
                        <td className="num">{formatMoney(m.refunds, c.currency, locale)}</td>
                        <td className="num">{formatMoney(m.expenses, c.currency, locale)}</td>
                        <td className="num">{formatMoney(m.net, c.currency, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          <section className="card">
            <h2>{t('baseSummary', { currency: data.baseCurrency })}</h2>
            <div className="grid grid--stats">
              <StatCard label={t('income')} value={base(data.income)} tone="positive" />
              <StatCard label={t('grossExpenses')} value={base(data.grossExpenses)} />
              <StatCard label={t('refunds')} value={base(data.refunds)} />
              <StatCard label={t('expenses')} value={base(data.expenses)} tone="negative" />
              <StatCard label={t('net')} value={base(data.net)} />
            </div>
            {data.unconvertedCount > 0 && (
              <Alert tone="warning">
                {t('unconvertedNotice', {
                  count: data.unconvertedCount,
                  items: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(
                    data.unconverted.map((u) =>
                      t('unconvertedItem', {
                        currency: u.currency,
                        income: formatMoney(u.income, u.currency, locale),
                        expenses: formatMoney(u.expenses, u.currency, locale),
                      }),
                    ),
                  ),
                })}
              </Alert>
            )}
            {data.ratesUsed.length > 0 && (
              <div className="small muted">
                <p>{t('conversionsIntro', { policy: data.conversionPolicy })}</p>
                <ul>
                  {data.ratesUsed.map((r, index) => (
                    <li key={`${index}-${r.fromCurrency}-${r.referenceDate}-${r.rate}-${r.source}`}>
                      {t('rateLine', {
                        from: r.fromCurrency,
                        rate: formatRate(r.rate),
                        to: r.toCurrency,
                        date: formatDate(r.referenceDate, locale),
                        source: sourceLabel(r.source),
                        movements: r.movements,
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
