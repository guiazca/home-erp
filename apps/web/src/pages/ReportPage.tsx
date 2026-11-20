import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type BalanceReport, type Me, type MonthlyReport } from '../lib/api';
import { formatMoney } from '../lib/format';

/**
 * Relatório mensal consolidado. Todos os totais vêm da API; este ecrã só
 * apresenta. A vista principal é por categoria (somando todas as contas); a
 * vista por pessoa é secundária e deriva do titular da conta.
 */

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function ReportPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const [month, setMonth] = useState(currentMonth());
  const [person, setPerson] = useState('');

  // Vista de todos (também alimenta a lista de pessoas do seletor).
  const everyone = useQuery<MonthlyReport>({
    queryKey: ['report-monthly', month],
    queryFn: () => api.get<MonthlyReport>(`/reports/monthly?month=${month}-15`),
  });
  const filtered = useQuery<MonthlyReport>({
    queryKey: ['report-monthly', month, person],
    queryFn: () => api.get<MonthlyReport>(`/reports/monthly?month=${month}-15&ownerMembershipId=${person}`),
    enabled: person !== '',
  });
  const balances = useQuery<BalanceReport>({
    queryKey: ['report-balances', month, person],
    queryFn: () =>
      api.get<BalanceReport>(
        `/reports/balances?month=${month}-15${person ? `&ownerMembershipId=${person}` : ''}`,
      ),
  });
  const report = person ? filtered.data : everyone.data;
  const isLoading = person ? filtered.isLoading : everyone.isLoading;
  const isError = person ? filtered.isError : everyone.isError;

  const money = (value: string) => formatMoney(value, report?.baseCurrency ?? me.household.baseCurrency, locale);

  return (
    <div>
      <h1>Relatório mensal</h1>
      <label>
        Mês{' '}
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </label>{' '}
      <label>
        Pessoa{' '}
        <select value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Todos (consolidado)</option>
          {(everyone.data?.expensesByPerson ?? [])
            .filter((p) => p.ownerMembershipId)
            .map((p, i) => (
              <option key={p.ownerMembershipId} value={p.ownerMembershipId!}>
                Pessoa {i + 1}
              </option>
            ))}
        </select>
      </label>

      {isLoading && <div className="empty">A carregar…</div>}
      {isError && <div className="alert alert--warning">Não foi possível carregar o relatório.</div>}

      {report && (
        <>
          <section>
            <h2>Totais por moeda</h2>
            <p className="muted small">Cada moeda é apresentada separadamente; nunca se somam euros e reais.</p>
            {report.byCurrency.length === 0 ? (
              <div className="empty">Sem movimentos neste mês.</div>
            ) : (
              report.byCurrency.map((c) => (
                <div key={c.currency} data-testid={`currency-${c.currency}`}>
                  <h3>{c.currency}</h3>
                  <p>Receitas: {formatMoney(c.income, c.currency, locale)}</p>
                  <p>Despesas: {formatMoney(c.expenses, c.currency, locale)}</p>
                  <p>Líquido: {formatMoney(c.net, c.currency, locale)}</p>
                  <p>Estornos já descontados: {formatMoney(c.refunds, c.currency, locale)}</p>
                  <table>
                    <tbody>
                      {c.expensesByCategory.map((cat) => (
                        <tr key={cat.categoryId}>
                          <td>{cat.name}</td>
                          <td>{formatMoney(cat.total, c.currency, locale)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
            {balances.data && balances.data.byCurrency.length > 0 && (
              <>
                <h3>Saldos por moeda (até ao fim do mês)</h3>
                {balances.data.byCurrency.map((b) => (
                  <p key={b.currency}>{formatMoney(b.balance, b.currency, locale)}</p>
                ))}
              </>
            )}
          </section>

          <section>
            <h2>Resumo na moeda base ({report.baseCurrency})</h2>
            <p>Receitas: {money(report.income)}</p>
            <p>Despesas: {money(report.expenses)}</p>
            <p>Líquido: {money(report.net)}</p>
            <p>Estornos já descontados nas despesas: {money(report.refunds)}</p>
            {report.unconvertedCount > 0 && (
              <p className="alert alert--warning">
                {report.unconvertedCount} movimento(s) sem valor na moeda base ficaram de fora destes totais (sem
                taxa de câmbio):{' '}
                {report.unconverted
                  .map(
                    (u) =>
                      `${u.currency} — receitas ${formatMoney(u.income, u.currency, locale)}, despesas ${formatMoney(u.expenses, u.currency, locale)}`,
                  )
                  .join('; ')}
                . Este total não é completo.
              </p>
            )}
            {report.ratesUsed.length > 0 && (
              <div className="small muted">
                <p>Conversões com taxas manuais ({report.conversionPolicy}):</p>
                <ul>
                  {report.ratesUsed.map((r) => (
                    <li key={`${r.fromCurrency}-${r.referenceDate}-${r.rate}`}>
                      1 {r.fromCurrency} = {r.rate} {r.toCurrency} (de {r.referenceDate}; fonte: {r.source};{' '}
                      {r.movements} movimento(s))
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section>
            <h2>Despesas por categoria</h2>
            {report.expensesByCategory.length === 0 ? (
              <div className="empty">Sem despesas neste mês.</div>
            ) : (
              <table>
                <tbody>
                  {report.expensesByCategory.map((c) => (
                    <tr key={c.categoryId}>
                      <td>{c.name}</td>
                      <td>{money(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <h2>Por pessoa (titular da conta)</h2>
            <table>
              <tbody>
                {report.expensesByPerson.map((p, i) => (
                  <tr key={p.ownerMembershipId ?? 'joint'}>
                    <td>{p.ownerMembershipId ? `Pessoa ${i + 1}` : 'Conta conjunta'}</td>
                    <td>{money(p.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h2>Fluxo diário</h2>
            <table>
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Receitas</th>
                  <th>Despesas</th>
                  <th>Líquido acumulado</th>
                </tr>
              </thead>
              <tbody>
                {report.dailyFlow.map((d) => (
                  <tr key={d.date}>
                    <td>{d.date}</td>
                    <td>{money(d.income)}</td>
                    <td>{money(d.expenses)}</td>
                    <td>{money(d.cumulativeNet)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
