import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type BalanceReport, type Category, type Me, type MonthlyReport } from '../../../lib/api';
import { CategoryTable } from './CategoryTable';
import { personName, usePeople } from '../../../lib/people';
import { Alert, ErrorAlert, Loading, SelectField, TextField, problemMessage } from '../../../ui';
import { currentMonth, formatDate, formatMoney, formatRate } from '../../../lib/format';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Relatório mensal consolidado. Todos os totais vêm da API; este ecrã só
 * apresenta. A vista principal é por categoria (somando todas as contas); a
 * vista por pessoa é secundária e deriva do titular da conta.
 */

export function ReportPage({ me }: { me: Me }) {
  const { t } = useTranslation('report');
  const locale = me.household.locale;
  const [month, setMonth] = useState(currentMonth());
  const [person, setPerson] = useState('');
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [currency, setCurrency] = useState('');

  const people = usePeople();
  const accounts = useQuery<Account[]>({ queryKey: queryKeys.accounts.all, queryFn: () => api.get<Account[]>('/finance/accounts') });
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  // One request per combination of views; without views it is the consolidated report.
  // The day is only a point inside the month: the server reads the month of it.
  const REPORT_DAY = '15';
  const views = new URLSearchParams({ month: `${month}-${REPORT_DAY}` });
  if (person) views.set('holderPersonId', person);
  if (account) views.set('accountId', account);
  if (category) views.set('categoryId', category);
  if (currency) views.set('currency', currency);
  const monthly = useQuery<MonthlyReport>({
    queryKey: queryKeys.reportMonthly.one(month, person, account, category, currency),
    queryFn: () => api.get<MonthlyReport>(`/finance/reports/monthly?${views.toString()}`),
  });
  // Currencies offered: the ones the household's accounts use, the base currency included.
  const currencies = [...new Set([me.household.baseCurrency, ...(accounts.data ?? []).map((a) => a.currency)])].sort();
  const balances = useQuery<BalanceReport>({
    queryKey: queryKeys.reportBalances.one(month, person),
    queryFn: () => {
      const params = new URLSearchParams({ month: `${month}-${REPORT_DAY}` });
      if (person) params.set('holderPersonId', person);
      return api.get<BalanceReport>(`/finance/reports/balances?${params.toString()}`);
    },
  });
  const benefits = balances.data?.benefits;
  const nameOf = (personId: string | null) => personName(people.data, personId, t('sharedAccount'));
  const report = monthly.data;
  const isLoading = monthly.isLoading;
  const isError = monthly.isError;

  const money = (value: string) => formatMoney(value, report?.baseCurrency ?? me.household.baseCurrency, locale);
  // Everyone of the household: someone with only income, or only unconverted
  // spending, has figures too.
  const owners = people.data ?? [];

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>

      <div className="card">
        <div className="form-row">
          <TextField label={t('month')} type="month" value={month} onChange={(value) => value && setMonth(value)} />
          <div>
            <SelectField label={t('person')} value={person} onChange={setPerson}>
              <option value="">{t('allPeople')}</option>
              {owners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </SelectField>
            {people.isError && (
              <Alert>
                {problemMessage(people.error) ? t('peopleErrorWithReason', { reason: problemMessage(people.error) }) : t('peopleError')}
              </Alert>
            )}
          </div>
          {accounts.isError && <ErrorAlert error={accounts.error} />}
          <SelectField label={t('account')} value={account} onChange={setAccount}>
            <option value="">{t('allAccounts')}</option>
            {(accounts.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </SelectField>
          {categories.isError && <ErrorAlert error={categories.error} />}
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
        </div>
      </div>

      {isLoading && <Loading />}
      {isError && <ErrorAlert error={monthly.error} />}

      {balances.isError && (
        <div className="card report-results">
          <ErrorAlert error={balances.error} />
        </div>
      )}

      {report && (
        <div className="stack report-results">
          <section className="card">
            <h2>{t('totals.title')}</h2>
            <p className="muted small flush">{t('totals.intro')}</p>
            {report.byCurrency.length === 0 ? (
              <div className="empty">{t('noMovements')}</div>
            ) : (
              report.byCurrency.map((c) => (
                <div key={c.currency} className="report-currency">
                  <h3>{c.currency}</h3>
                  <div className="grid grid--stats">
                    <div>
                      <div className="stat__label">{t('totals.income')}</div>
                      <div className="stat__value positive">{formatMoney(c.income, c.currency, locale)}</div>
                    </div>
                    <div>
                      <div className="stat__label">{t('totals.grossExpenses')}</div>
                      <div className="stat__value">{formatMoney(c.grossExpenses, c.currency, locale)}</div>
                    </div>
                    <div>
                      <div className="stat__label">{t('totals.refunds')}</div>
                      <div className="stat__value">{formatMoney(c.refunds, c.currency, locale)}</div>
                      <div className="stat__hint">{t('totals.refundsHint')}</div>
                    </div>
                    <div>
                      <div className="stat__label">{t('totals.expenses')}</div>
                      <div className="stat__value negative">{formatMoney(c.expenses, c.currency, locale)}</div>
                    </div>
                    <div>
                      <div className="stat__label">{t('totals.net')}</div>
                      <div className="stat__value">{formatMoney(c.net, c.currency, locale)}</div>
                    </div>
                  </div>
                  <CategoryTable
                    caption={t('totals.categoryCaption', { currency: c.currency })}
                    rows={c.expensesByCategory}
                    money={(v: string) => formatMoney(v, c.currency, locale)}
                  />
                </div>
              ))
            )}
          </section>

          {balances.data && balances.data.byCurrency.length > 0 && (
            <section className="card">
              <h2>{t('balances.title')}</h2>
              <div className="grid grid--stats">
                {balances.data.byCurrency.map((b) => (
                  <div key={b.currency}>
                    <div className="stat__label">{b.currency}</div>
                    <div className="stat__value">{formatMoney(b.balance, b.currency, locale)}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {benefits && benefits.byCurrency.length > 0 && (
            <section className="card">
              <h2>{t('benefits.title')}</h2>
              <div className="grid grid--stats">
                {benefits.byCurrency.map((b) => (
                  <div key={b.currency}>
                    <div className="stat__label">{b.currency}</div>
                    <div className="stat__value">{formatMoney(b.balance, b.currency, locale)}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <h2>{t('base.summary', { currency: report.baseCurrency })}</h2>
            <div className="grid grid--stats">
              <div>
                <div className="stat__label">{t('base.income')}</div>
                <div className="stat__value positive">{money(report.income)}</div>
              </div>
              <div>
                <div className="stat__label">{t('base.grossExpenses')}</div>
                <div className="stat__value">{money(report.grossExpenses)}</div>
              </div>
              <div>
                <div className="stat__label">{t('base.refunds')}</div>
                <div className="stat__value">{money(report.refunds)}</div>
              </div>
              <div>
                <div className="stat__label">{t('base.expenses')}</div>
                <div className="stat__value negative">{money(report.expenses)}</div>
              </div>
              <div>
                <div className="stat__label">{t('base.net')}</div>
                <div className="stat__value">{money(report.net)}</div>
              </div>
            </div>
            {report.unconvertedCount > 0 && (
              <div className="alert alert--warning" role="alert">
                {t('unconverted', {
                  count: report.unconvertedCount,
                  items: report.unconverted
                    .map((u) =>
                      t('unconvertedItem', {
                        currency: u.currency,
                        income: formatMoney(u.income, u.currency, locale),
                        expenses: formatMoney(u.expenses, u.currency, locale),
                      }),
                    )
                    .join('; '),
                })}
              </div>
            )}
            {report.ratesUsed.length > 0 && (
              <div className="small muted">
                <p>{t('conversionsIntro', { policy: report.conversionPolicy })}</p>
                <ul>
                  {report.ratesUsed.map((r) => (
                    <li key={`${r.fromCurrency}-${r.referenceDate}-${r.rate}`}>
                      {t('rateLine', {
                        from: r.fromCurrency,
                        rate: formatRate(r.rate),
                        to: r.toCurrency,
                        date: formatDate(r.referenceDate, locale),
                        // A source the person wrote is shown as written; only the system code gets a label.
                        source: r.source === 'manual' ? t('rateSource.manual') : r.source,
                        movements: r.movements,
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card">
            <h2>{t('categoryBase.title', { currency: report.baseCurrency })}</h2>
            {report.expensesByCategory.length === 0 ? (
              <div className="empty">{t('categoryBase.empty')}</div>
            ) : (
              <CategoryTable caption={t('categoryBase.caption')} rows={report.expensesByCategory} money={money} />
            )}
          </section>

          <section className="card">
            <h2>{t('byPerson.title')}</h2>
            {report.expensesByPerson.length === 0 ? (
              <div className="empty">{t('byPerson.empty')}</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <tbody>
                    {report.expensesByPerson.map((p) => (
                      <tr key={p.personId ?? 'shared'}>
                        <td>{nameOf(p.personId)}</td>
                        <td className="num">{money(p.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h2>{t('dailyFlow.title')}</h2>
            {report.dailyFlow.length === 0 ? (
              <div className="empty">{t('dailyFlow.empty')}</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('dailyFlow.day')}</th>
                      <th className="num">{t('dailyFlow.income')}</th>
                      <th className="num">{t('dailyFlow.expenses')}</th>
                      <th className="num">{t('dailyFlow.cumulative')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.dailyFlow.map((d) => (
                      <tr key={d.date}>
                        <td>{formatDate(d.date, locale)}</td>
                        <td className="num">{money(d.income)}</td>
                        <td className="num">{money(d.expenses)}</td>
                        <td className="num">{money(d.cumulativeNet)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
