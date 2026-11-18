import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Me, type MonthlyReport } from '../lib/api';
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

  const { data: report, isLoading, isError } = useQuery<MonthlyReport>({
    queryKey: ['report-monthly', month],
    queryFn: () => api.get<MonthlyReport>(`/reports/monthly?month=${month}-15`),
  });

  const money = (value: string) => formatMoney(value, report?.baseCurrency ?? me.household.baseCurrency, locale);

  return (
    <div>
      <h1>Relatório mensal</h1>
      <label>
        Mês{' '}
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </label>

      {isLoading && <div className="empty">A carregar…</div>}
      {isError && <div className="alert alert--warning">Não foi possível carregar o relatório.</div>}

      {report && (
        <>
          <section>
            <h2>Resumo</h2>
            <p>Receitas: {money(report.income)}</p>
            <p>Despesas: {money(report.expenses)}</p>
            <p>Líquido: {money(report.net)}</p>
            <p>Estornos já descontados nas despesas: {money(report.refunds)}</p>
            {report.unconvertedCount > 0 && (
              <p className="alert alert--warning">
                {report.unconvertedCount} movimento(s) sem valor na moeda base ficaram de fora dos totais.
              </p>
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
