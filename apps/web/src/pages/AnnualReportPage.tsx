import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type AnnualReport, type Me } from '../lib/api';
import { formatDate, formatMoney, formatRate, todayIso } from '../lib/format';

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/**
 * Relatório anual. Totais por moeda original (sempre completos) e, à parte, o
 * resumo convertido para a moeda base só com taxas manuais válidas. Tudo vem
 * da API; este ecrã só apresenta.
 */
export function AnnualReportPage({ me }: { me: Me }) {
  const locale = me.household.locale;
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
        <h1>Relatório anual</h1>
      </div>
      <div className="card">
        <div className="field" style={{ maxWidth: '12rem' }}>
          <label htmlFor="ann-year">Ano</label>
          <input
            id="ann-year"
            type="number"
            min={2000}
            max={2100}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 2000 && n <= 2100) setYear(n);
            }}
          />
        </div>
        <div className="row" style={{ marginTop: 'var(--space-3)' }}>
          <a className="button" href={`/api/v1/reports/export/annual?year=${year}`} download>
            Descarregar CSV do ano
          </a>
        </div>
      </div>

      {isLoading && <div className="empty">A carregar…</div>}
      {isError && (
        <div className="alert alert--error" role="alert">
          Não foi possível carregar o relatório.
        </div>
      )}

      {data && (
        <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
          {data.byCurrency.length === 0 && <div className="card empty">Sem movimentos neste ano.</div>}
          {data.byCurrency.map((c) => (
            <section className="card" key={c.currency} data-testid={`annual-${c.currency}`}>
              <h2>{c.currency}</h2>
              <div className="grid grid--stats">
                <div>
                  <div className="stat__label">Receitas</div>
                  <div className="stat__value positive">{formatMoney(c.income, c.currency, locale)}</div>
                  {c.previousYear && (
                    <div className="stat__hint">Ano anterior: {formatMoney(c.previousYear.income, c.currency, locale)}</div>
                  )}
                </div>
                <div>
                  <div className="stat__label">Despesas brutas</div>
                  <div className="stat__value">{formatMoney(c.grossExpenses, c.currency, locale)}</div>
                </div>
                <div>
                  <div className="stat__label">Reembolsos</div>
                  <div className="stat__value">{formatMoney(c.refunds, c.currency, locale)}</div>
                </div>
                <div>
                  <div className="stat__label">Despesas líquidas</div>
                  <div className="stat__value negative">{formatMoney(c.expenses, c.currency, locale)}</div>
                  {c.previousYear && (
                    <div className="stat__hint">Ano anterior: {formatMoney(c.previousYear.expenses, c.currency, locale)}</div>
                  )}
                </div>
                <div>
                  <div className="stat__label">Líquido</div>
                  <div className="stat__value">{formatMoney(c.net, c.currency, locale)}</div>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mês</th>
                      <th className="num">Receitas</th>
                      <th className="num">Despesas brutas</th>
                      <th className="num">Reembolsos</th>
                      <th className="num">Despesas líquidas</th>
                      <th className="num">Líquido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.months.map((m) => (
                      <tr key={m.month}>
                        <td>{MONTHS[m.month - 1]}</td>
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
            <h2>Resumo na moeda base ({data.baseCurrency})</h2>
            <div className="grid grid--stats">
              <div>
                <div className="stat__label">Receitas</div>
                <div className="stat__value positive">{base(data.income)}</div>
              </div>
              <div>
                <div className="stat__label">Despesas brutas</div>
                <div className="stat__value">{base(data.grossExpenses)}</div>
              </div>
              <div>
                <div className="stat__label">Reembolsos</div>
                <div className="stat__value">{base(data.refunds)}</div>
              </div>
              <div>
                <div className="stat__label">Despesas líquidas</div>
                <div className="stat__value negative">{base(data.expenses)}</div>
              </div>
              <div>
                <div className="stat__label">Líquido</div>
                <div className="stat__value">{base(data.net)}</div>
              </div>
            </div>
            {data.unconvertedCount > 0 && (
              <div className="alert alert--warning" role="alert">
                {data.unconvertedCount} movimento(s) sem taxa de câmbio válida ficaram de fora deste resumo:{' '}
                {data.unconverted
                  .map(
                    (u) =>
                      `${u.currency} — receitas ${formatMoney(u.income, u.currency, locale)}, despesas ${formatMoney(u.expenses, u.currency, locale)}`,
                  )
                  .join('; ')}
                . Este total não é completo.
              </div>
            )}
            {data.ratesUsed.length > 0 && (
              <div className="small muted">
                <p>Conversões com taxas manuais ({data.conversionPolicy}):</p>
                <ul>
                  {data.ratesUsed.map((r) => (
                    <li key={`${r.fromCurrency}-${r.referenceDate}-${r.rate}`}>
                      1 {r.fromCurrency} = {formatRate(r.rate)} {r.toCurrency} (de {formatDate(r.referenceDate, locale)}; fonte: {r.source};{' '}
                      {r.movements} movimento(s))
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
