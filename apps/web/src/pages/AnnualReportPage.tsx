import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type AnnualReport, type Me } from '../lib/api';
import { formatDate, formatMoney, formatRate, todayIso } from '../lib/format';
import { Alert, EmptyState, Loading, StatCard, TextField } from '../ui';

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
  const { data, isLoading, isError } = useQuery<AnnualReport>({
    queryKey: ['report-annual', year],
    queryFn: () => api.get<AnnualReport>(`/reports/annual?year=${year}`),
  });
  const base = (v: string) => formatMoney(v, data?.baseCurrency ?? me.household.baseCurrency, locale);

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <div className="card">
        <div className="annual-year">
          <TextField
            label={t('year')}
            type="number"
            min={2000}
            max={2100}
            value={draft}
            onChange={(value) => {
              setDraft(value);
              // eslint-disable-next-line no-restricted-syntax -- valor de um campo de ano/inteiro, não é montante
              const n = Number(value);
              if (Number.isInteger(n) && n >= 2000 && n <= 2100) setYear(n);
            }}
          />
        </div>
        <div className="row annual-actions">
          <a className="button" href={`/api/v1/reports/export/annual?year=${year}`} download>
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
            <section className="card" key={c.currency} data-testid={`annual-${c.currency}`}>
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
                  items: data.unconverted
                    .map((u) =>
                      t('unconvertedItem', {
                        currency: u.currency,
                        income: formatMoney(u.income, u.currency, locale),
                        expenses: formatMoney(u.expenses, u.currency, locale),
                      }),
                    )
                    .join('; '),
                })}
              </Alert>
            )}
            {data.ratesUsed.length > 0 && (
              <div className="small muted">
                <p>{t('conversionsIntro', { policy: data.conversionPolicy })}</p>
                <ul>
                  {data.ratesUsed.map((r) => (
                    <li key={`${r.fromCurrency}-${r.referenceDate}-${r.rate}`}>
                      {t('rateLine', {
                        from: r.fromCurrency,
                        rate: formatRate(r.rate),
                        to: r.toCurrency,
                        date: formatDate(r.referenceDate, locale),
                        source: r.source,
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
