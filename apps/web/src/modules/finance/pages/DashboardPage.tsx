import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import { api, type Category, type DashboardSummary, type Me } from '../../../lib/api';
import { STATEMENT_STATUS_LABELS, formatDateShort, formatMoney, isNegative, signOf } from '../../../lib/format';
import { hasValue } from '../../../lib/refunds';
import { Badge, QueryState } from '../../../ui';
import { BalanceTrendChart } from './BalanceTrendChart';
import { MonthlyTrendChart } from './MonthlyTrendChart';
import { queryKeys } from '../../../lib/query-keys';

const STATEMENT_TONE: Record<string, 'positive' | 'warning' | 'negative' | 'neutral'> = {
  PAID: 'positive',
  PARTIALLY_PAID: 'warning',
  OVERDUE: 'negative',
};

/**
 * Cada componente responde a uma pergunta financeira concreta.
 * Se não responder a nenhuma, não entra. Ver secção 20 do estudo financeiro.
 */
export function DashboardPage({ me }: { me: Me }) {
  const { t } = useTranslation('dashboard');
  const locale = me.household.locale;
  // Período (AAAA-MM; vazio = mês em curso) e moeda: filtram a apresentação, nunca somam moedas.
  const [month, setMonth] = useState('');
  const [currency, setCurrency] = useState('');
  // Conta e categoria restringem os fluxos, a tendência e as categorias (a API decide); saldos e cartões não.
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const query = new URLSearchParams();
  if (month) query.set('month', month);
  if (accountId) query.set('accountId', accountId);
  if (categoryId) query.set('categoryId', categoryId);
  const queryString = query.toString();
  const summary = useQuery<DashboardSummary>({
    queryKey: queryKeys.dashboard.month(month, accountId, categoryId),
    queryFn: () => api.get<DashboardSummary>(`/finance/dashboard/summary${queryString ? `?${queryString}` : ''}`),
  });
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });

  const { data } = summary;
  if (!data) return <QueryState query={summary}>{() => null}</QueryState>;

  const inCurrency = (code: string) => !currency || code === currency;
  const currencies = Object.keys(data.balancesByCurrency).filter(inCurrency);
  const hasData = data.accounts.length > 0;
  // Without a currency filter, the figures of the monthly report in the base currency; with one, that currency as recorded.
  const months = currency ? data.month.byCurrency.filter((m) => m.currency === currency) : [{ ...data.month, currency: data.baseCurrency }];
  const hasOtherCurrencies = data.month.byCurrency.some((m) => m.currency !== data.baseCurrency);
  const flowList = (rows: Array<{ currency: string; income: string; expense: string }>) =>
    rows
      .map((r) =>
        t('currencyFlow', {
          currency: r.currency,
          income: formatMoney(r.income, r.currency, locale),
          expense: formatMoney(r.expense, r.currency, locale),
        }),
      )
      .join('; ');
  const trend = (data.monthlyTrend ?? []).map((m) => ({
    month: m.month,
    byCurrency: currency
      ? m.byCurrency.filter((c) => c.currency === currency)
      : m.byCurrency.length
        ? [m.total, ...m.unconverted.filter((u) => u.currency !== data.baseCurrency)]
        : [],
  }));
  const offeredCurrencies = [...new Set([...Object.keys(data.balancesByCurrency), ...data.month.byCurrency.map((m) => m.currency)])].sort();

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        <span className="muted small">
          {formatDateShort(data.period.from, locale)} — {formatDateShort(data.period.to, locale)}
        </span>
      </div>

      <div className="form-row filters-row">
        <div className="field">
          <label htmlFor="dash-month">{t('filters.month')}</label>
          <input id="dash-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="dash-currency">{t('filters.currency')}</label>
          <select id="dash-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="">{t('filters.allCurrencies')}</option>
            {offeredCurrencies.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dash-account">{t('filters.account')}</label>
          <select id="dash-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">{t('filters.allAccounts')}</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dash-category">{t('filters.category')}</label>
          <select id="dash-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{t('filters.allCategories')}</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        {month && (
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn--secondary" onClick={() => setMonth('')}>
              {t('filters.currentMonth')}
            </button>
          </div>
        )}
        {(accountId || categoryId) && (
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setAccountId('');
                setCategoryId('');
              }}
            >
              {t('filters.clearScope')}
            </button>
          </div>
        )}
      </div>

      {!hasData && (
        <div className="card empty">
          <p>{t('noAccounts')}</p>
          <p className="small">{t('noAccountsHint')}</p>
        </div>
      )}

      {hasData && (
        <div className="stack">
          {/* Quanto temos? — por moeda, nunca somadas entre si */}
          <section className="grid grid--stats">
            {currencies.map((currency) => (
              <div className="card" key={currency}>
                <div className="stat__label">{t('balanceTotal', { suffix: currencies.length > 1 ? ` ${currency}` : '' })}</div>
                <div className="stat__value">{formatMoney(data.balancesByCurrency[currency]!, currency, locale)}</div>
                <div className="stat__hint">{t('assetAccounts')}</div>
              </div>
            ))}

            {/* Benefícios: valor de uso condicionado, à parte do dinheiro. */}
            {Object.entries(data.benefitsByCurrency ?? {})
              .filter(([code]) => inCurrency(code))
              .map(([code, total]) => (
                <div className="card" key={`benefit-${code}`}>
                  <div className="stat__label">{t('benefitCards', { currency: code })}</div>
                  <div className="stat__value">{formatMoney(total, code, locale)}</div>
                  <div className="stat__hint">
                    <Link to="/beneficios">{t('notInBalance')}</Link>
                  </div>
                </div>
              ))}

            {/* O mês, um total por moeda: EUR e BRL nunca se somam. */}
            {months.map((month) => {
              const suffix = months.length > 1 ? ` ${month.currency}` : '';
              return (
                <Fragment key={month.currency}>
                  <div className="card">
                    <div className="stat__label">{t('incomeMonth', { suffix })}</div>
                    <div className="stat__value positive">{formatMoney(month.income, month.currency, locale)}</div>
                  </div>

                  <div className="card">
                    <div className="stat__label">{t('expenseMonth', { suffix })}</div>
                    <div className="stat__value negative">{formatMoney(month.expense, month.currency, locale)}</div>
                    <div className="stat__hint">
                      {hasValue(month.refunds)
                        ? t('grossAndRefunds', {
                            gross: formatMoney(month.grossExpense, month.currency, locale),
                            refunds: formatMoney(month.refunds, month.currency, locale),
                          })
                        : t('transfersNotCounted')}
                    </div>
                  </div>

                  <div className="card">
                    <div className="stat__label">{t('resultMonth', { suffix })}</div>
                    <div className={`stat__value ${isNegative(month.net) ? 'negative' : 'positive'}`}>
                      {formatMoney(month.net, month.currency, locale)}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </section>

          {!currency && hasOtherCurrencies && (
            <p className="small muted">
              {t('converted', { currency: data.baseCurrency, list: flowList(data.month.byCurrency) })}
              {data.month.unconverted.length > 0 && ` ${t('unconverted', { list: flowList(data.month.unconverted) })}`}
            </p>
          )}

          {/* Como evoluiu? — receitas e despesas, seis meses, uma figura por moeda */}
          {trend.length > 0 && (
            <section className="card">
              <h2>{t('trend.title')}</h2>
              <MonthlyTrendChart months={trend} locale={locale} />
            </section>
          )}

          {/* Como evoluíram os saldos? — fim de cada mês, uma figura por moeda */}
          {data.balanceTrend && data.balanceTrend.length > 0 && (
            <section className="card">
              <h2>{t('balance.section')}</h2>
              <BalanceTrendChart
                months={data.balanceTrend.map((m) => ({ ...m, byCurrency: m.byCurrency.filter((c) => inCurrency(c.currency)) }))}
                locale={locale}
              />
            </section>
          )}

          <div className="grid grid--two">
            {/* Quanto está comprometido? */}
            <section className="card">
              <div className="spread dashboard-upcoming-head">
                <h2 className="flush">{t('upcoming.title')}</h2>
                {Object.entries(data.upcoming.totalByCurrency)
                  .filter(([code]) => inCurrency(code))
                  .map(([code, total]) => (
                    <Badge key={code} tone="warning">
                      {formatMoney(total, code, locale)}
                    </Badge>
                  ))}
              </div>

              {Boolean(data.upcoming.withoutAmount) && (
                <p className="small muted">{t('upcoming.withoutAmount', { count: data.upcoming.withoutAmount })}</p>
              )}
              {data.upcoming.items.length === 0 ? (
                <p className="empty small">{t('upcoming.empty')}</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('upcoming.date')}</th>
                        <th>{t('upcoming.commitment')}</th>
                        <th className="num">{t('upcoming.amount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.upcoming.items.slice(0, 10).map((item, index) => (
                        <tr key={`${item.kind}-${item.label}-${index}`}>
                          <td className="muted">{formatDateShort(item.dueDate, locale)}</td>
                          <td>
                            {item.label}{' '}
                            <Badge>
                              {item.kind === 'INSTALLMENT' && item.includedInStatement
                                ? t('upcoming.installmentInStatement')
                                : t(`kind.${item.kind}`, { defaultValue: item.kind })}
                            </Badge>
                          </td>
                          <td className="num">{item.amount && item.currency ? formatMoney(item.amount, item.currency, locale) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.upcoming.items.length > 10 && (
                    <p className="small muted">
                      <Trans
                        i18nKey="upcoming.moreHint"
                        ns="dashboard"
                        values={{ count: data.upcoming.items.length - 10 }}
                        components={{ calendar: <Link to="/calendario" /> }}
                      />
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Onde gastámos? */}
            <section className="card">
              <h2>{t('topCategories.title')}</h2>
              {data.topCategories.length === 0 ? (
                <p className="empty small">{t('topCategories.empty')}</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {data.topCategories
                        .filter((c) => inCurrency(c.currency))
                        .map((category) => (
                          <tr key={`${category.categoryId}-${category.currency}`}>
                            <td>{category.name}</td>
                            <td className="num">{formatMoney(category.amount, category.currency, locale)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Quanto devemos nos cartões? */}
          {data.cards.length > 0 && (
            <section className="card">
              <h2>{t('cards.title')}</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('cards.card')}</th>
                      <th>{t('cards.closing')}</th>
                      <th>{t('cards.due')}</th>
                      <th className="num">{t('cards.statement')}</th>
                      <th className="num">{t('cards.outstanding')}</th>
                      <th>{t('cards.status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cards.map((card) => (
                      <tr key={card.id}>
                        <td>{card.name}</td>
                        <td className="muted">
                          {card.currentStatement ? formatDateShort(card.currentStatement.closingDate, locale) : '—'}
                        </td>
                        <td className="muted">{card.currentStatement ? formatDateShort(card.currentStatement.dueDate, locale) : '—'}</td>
                        <td className="num">
                          {card.currentStatement ? formatMoney(card.currentStatement.total, card.currency, locale) : '—'}
                        </td>
                        <td className="num">
                          {card.currentStatement && signOf(card.currentStatement.creditApplied) > 0 && (
                            <div className="small muted">
                              {t('cards.creditApplied', {
                                amount: formatMoney(card.currentStatement.creditApplied, card.currency, locale),
                              })}
                            </div>
                          )}
                          {signOf(card.owed) > 0 ? (
                            <>
                              {formatMoney(card.currentStatement?.outstanding ?? card.owed, card.currency, locale)}
                              {/* The whole debt is labelled apart: it spans every statement, not only the one shown. */}
                              <div className="small muted">
                                {t('cards.totalDebt', { amount: formatMoney(card.owed, card.currency, locale) })}
                              </div>
                              {signOf(card.overdue) > 0 && (
                                <div className="small negative">
                                  {t('cards.overdue', {
                                    amount: formatMoney(card.overdue, card.currency, locale),
                                    count: card.overdueCount,
                                  })}
                                </div>
                              )}
                            </>
                          ) : (
                            formatMoney('0', card.currency, locale)
                          )}
                        </td>
                        <td>
                          {card.currentStatement && (
                            <Badge tone={STATEMENT_TONE[card.currentStatement.status] ?? 'neutral'}>
                              {STATEMENT_STATUS_LABELS[card.currentStatement.status] ?? card.currentStatement.status}
                            </Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
