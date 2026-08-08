import { useQuery } from '@tanstack/react-query';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, type Me } from './lib/api';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AccountsPage } from './pages/AccountsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { CardsPage } from './pages/CardsPage';

export function App() {
  const { data: me, isLoading, isError } = useQuery<Me>({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/auth/me'),
    retry: false,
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
          <NavLink to="/transacoes">Transações</NavLink>
          <NavLink to="/contas">Contas</NavLink>
          <NavLink to="/cartoes">Cartões</NavLink>
        </nav>
      </aside>

      <main className="main">
        <Routes>
          <Route path="/" element={<DashboardPage me={me} />} />
          <Route path="/transacoes" element={<TransactionsPage me={me} />} />
          <Route path="/contas" element={<AccountsPage me={me} />} />
          <Route path="/cartoes" element={<CardsPage me={me} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
