import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type BalanceReport, type Me, type Member, type MonthlyReport } from '../lib/api';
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
      api.get<BalanceReport>(`/reports/balances?month=${month}-15${person ? `&ownerMembershipId=${person}` : ''}`),
  });
  const members = useQuery<Member[]>({
    queryKey: ['members'],
    queryFn: () => api.get<Member[]>('/auth/members'),
  });
  const nameOf = (membershipId: string | null) =>
    membershipId
      ? (members.data?.find((m) => m.membershipId === membershipId)?.displayName ?? 'Outra pessoa')
      : 'Conta conjunta';
  const report = person ? filtered.data : everyone.data;
  const isLoading = person ? filtered.isLoading : everyone.isLoading;
  const isError = person ? filtered.isError : everyone.isError;

  const money = (value: string) => formatMoney(value, report?.baseCurrency ?? me.household.baseCurrency, locale);
  const owners = (everyone.data?.expensesByPerson ?? []).filter((p) => p.ownerMembershipId);

  return (
    <>
      <div className="page-header">
        <h1>Relatório mensal</h1>
      </div>

      <div className="card">
        <div className="form-row">
          <div className="field">
            <label htmlFor="rep-month">Mês</label>
            <input
              id="rep-month"
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="rep-person">Pessoa</label>
            <select id="rep-person" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Todos (consolidado)</option>
              {owners.map((p) => (
                <option key={p.ownerMembershipId} value={p.ownerMembershipId!}>
                  {nameOf(p.ownerMembershipId)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {isLoading && <div className="empty">A carregar…</div>}
      {isError && (
        <div className="alert alert--error" role="alert">
          Não foi possível carregar o relatório.
        </div>
      )}

      {report && (
        <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
          <section className="card">
            <h2>Totais por moeda</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
              Cada moeda é apresentada separadamente; nunca se somam euros e reais.
            </p>
            {report.byCurrency.length === 0 ? (
              <div className="empty">Sem movimentos neste mês.</div>
            ) : (
              report.byCurrency.map((c) => (
                <div key={c.currency} data-testid={`currency-${c.currency}`} style={{ marginBottom: 'var(--space-4)' }}>
                  <h3>{c.currency}</h3>
                  <div className="grid grid--stats">
                    <div>
                      <div className="stat__label">Receitas</div>
                      <div className="stat__value positive">{formatMoney(c.income, c.currency, locale)}</div>
                    </div>
                    <div>
                      <div className="stat__label">Despesas</div>
                      <div className="stat__value negative">{formatMoney(c.expenses, c.currency, locale)}</div>
                    </div>
                    <div>
                      <div className="stat__label">Líquido</div>
                      <div className="stat__value">{formatMoney(c.net, c.currency, locale)}</div>
                      <div className="stat__hint">Estornos já descontados: {formatMoney(c.refunds, c.currency, locale)}</div>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <tbody>
                        {c.expensesByCategory.map((cat) => (
                          <tr key={cat.categoryId}>
                            <td>{cat.name}</td>
                            <td className="num">{formatMoney(cat.total, c.currency, locale)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </section>

          {balances.data && balances.data.byCurrency.length > 0 && (
            <section className="card">
              <h2>Saldos por moeda (até ao fim do mês)</h2>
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

          {(balances.data?.benefits?.byCurrency.length ?? 0) > 0 && (
            <section className="card">
              <h2>Cartões alimentação (não incluídos nos saldos acima)</h2>
              <div className="grid grid--stats">
                {balances.data!.benefits!.byCurrency.map((b) => (
                  <div key={b.currency}>
                    <div className="stat__label">{b.currency}</div>
                    <div className="stat__value">{formatMoney(b.balance, b.currency, locale)}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <h2>Resumo na moeda base ({report.baseCurrency})</h2>
            <div className="grid grid--stats">
              <div>
                <div className="stat__label">Receitas</div>
                <div className="stat__value positive">{money(report.income)}</div>
              </div>
              <div>
                <div className="stat__label">Despesas</div>
                <div className="stat__value negative">{money(report.expenses)}</div>
              </div>
              <div>
                <div className="stat__label">Líquido</div>
                <div className="stat__value">{money(report.net)}</div>
                <div className="stat__hint">Estornos já descontados: {money(report.refunds)}</div>
              </div>
            </div>
            {report.unconvertedCount > 0 && (
              <div className="alert alert--warning" role="alert">
                {report.unconvertedCount} movimento(s) sem valor na moeda base ficaram de fora destes totais (sem taxa
                de câmbio):{' '}
                {report.unconverted
                  .map(
                    (u) =>
                      `${u.currency} — receitas ${formatMoney(u.income, u.currency, locale)}, despesas ${formatMoney(u.expenses, u.currency, locale)}`,
                  )
                  .join('; ')}
                . Este total não é completo.
              </div>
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

          <section className="card">
            <h2>Despesas por categoria ({report.baseCurrency})</h2>
            {report.expensesByCategory.length === 0 ? (
              <div className="empty">Sem despesas convertidas neste mês.</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <tbody>
                    {report.expensesByCategory.map((c) => (
                      <tr key={c.categoryId}>
                        <td>{c.name}</td>
                        <td className="num">{money(c.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h2>Por pessoa (titular da conta)</h2>
            {report.expensesByPerson.length === 0 ? (
              <div className="empty">Sem despesas neste mês.</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <tbody>
                    {report.expensesByPerson.map((p) => (
                      <tr key={p.ownerMembershipId ?? 'joint'}>
                        <td>{nameOf(p.ownerMembershipId)}</td>
                        <td className="num">{money(p.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h2>Fluxo diário</h2>
            {report.dailyFlow.length === 0 ? (
              <div className="empty">Sem movimentos convertidos neste mês.</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Dia</th>
                      <th className="num">Receitas</th>
                      <th className="num">Despesas</th>
                      <th className="num">Líquido acumulado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.dailyFlow.map((d) => (
                      <tr key={d.date}>
                        <td>{d.date}</td>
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
