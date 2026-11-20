import { useQuery } from '@tanstack/react-query';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, type InboxCounts, type Me } from './lib/api';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AccountsPage } from './pages/AccountsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { CardsPage } from './pages/CardsPage';
import { InboxPage } from './pages/InboxPage';
import { ImportPage } from './pages/ImportPage';
import { BudgetPage } from './pages/BudgetPage';
import { ReportPage } from './pages/ReportPage';
import { RatesPage } from './pages/RatesPage';
import { RulesPage } from './pages/RulesPage';
import { AnnualReportPage } from './pages/AnnualReportPage';
import { TransferPairingPage } from './pages/TransferPairingPage';

export function App() {
  const { data: me, isLoading, isError } = useQuery<Me>({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/auth/me'),
    retry: false,
  });

  const { data: counts } = useQuery<InboxCounts>({
    queryKey: ['inbox-counts'],
    queryFn: () => api.get<InboxCounts>('/inbox/counts'),
    enabled: Boolean(me),
  });

  if (isLoading) {
    return <div className="empty">A carregar…</div>;
  }

  if (isError || !me) {
    return <LoginPage />;
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <div className="sidebar__brand">Home ERP</div>
          <div className="sidebar__household">{me.household.name}</div>
        </div>
        <nav className="nav">
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          <NavLink to="/atencao">
            <span className="spread">
              <span>Precisa de atenção</span>
              {counts && counts.open > 0 && (
                <span
                  className={`badge ${counts.high > 0 ? 'badge--negative' : 'badge--warning'}`}
                  aria-label={`${counts.open} itens por rever`}
                >
                  {counts.open}
                </span>
              )}
            </span>
          </NavLink>
          <NavLink to="/transacoes">Transações</NavLink>
          <NavLink to="/contas">Contas</NavLink>
          <NavLink to="/relatorio">Relatório</NavLink>
          <NavLink to="/relatorio-anual">Relatório anual</NavLink>
          <NavLink to="/conciliacao">Conciliar</NavLink>
          <NavLink to="/regras">Regras</NavLink>
          <NavLink to="/cambio">Câmbio</NavLink>
          <NavLink to="/orcamento">Orçamento</NavLink>
          <NavLink to="/cartoes">Cartões</NavLink>
          <NavLink to="/importar">Importar</NavLink>
        </nav>
      </aside>

      <main className="main">
        <Routes>
          <Route path="/" element={<DashboardPage me={me} />} />
          <Route path="/atencao" element={<InboxPage me={me} />} />
          <Route path="/transacoes" element={<TransactionsPage me={me} />} />
          <Route path="/contas" element={<AccountsPage me={me} />} />
          <Route path="/relatorio" element={<ReportPage me={me} />} />
          <Route path="/relatorio-anual" element={<AnnualReportPage me={me} />} />
          <Route path="/conciliacao" element={<TransferPairingPage me={me} />} />
          <Route path="/regras" element={<RulesPage me={me} />} />
          <Route path="/cambio" element={<RatesPage me={me} />} />
          <Route path="/orcamento" element={<BudgetPage me={me} />} />
          <Route path="/cartoes" element={<CardsPage me={me} />} />
          <Route path="/importar" element={<ImportPage me={me} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
