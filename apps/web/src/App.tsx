import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, ApiError, type InboxCounts, type InstanceInfo, type MaintenanceInfo, type Me } from './lib/api';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AccountsPage } from './pages/AccountsPage';
import { ContractsPage } from './pages/ContractsPage';
import { BenefitCardsPage } from './pages/BenefitCardsPage';
import { InvestmentsPage } from './pages/InvestmentsPage';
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
import { BackupPage } from './pages/BackupPage';
import { UsersSettingsPage } from './pages/UsersSettingsPage';
import { RecurringPage } from './pages/RecurringPage';
import { UtilitiesPage } from './pages/UtilitiesPage';

/**
 * Restauro em curso: a API recusa tudo com 503 e o ecrã normal não faz sentido
 * (nem sequer o de login). Consulta um estado público, sem base de dados.
 */
function MaintenanceScreen({ info }: { info?: MaintenanceInfo }) {
  return (
    <div className="auth">
      <div className="card auth__box stack" role="status" aria-live="polite">
        <h1 style={{ margin: 0 }}>Em manutenção</h1>
        <p style={{ margin: 0 }}>
          O Home ERP está a ser restaurado a partir de um backup ({info?.phase ?? 'a verificar'}). Nada é perdido: o estado
          anterior fica guardado.
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          Esta página atualiza-se sozinha. Normalmente demora alguns minutos.
        </p>
      </div>
    </div>
  );
}

export function App() {
  const [maintenanceHint, setMaintenanceHint] = useState(false);
  useEffect(() => {
    const on = () => setMaintenanceHint(true);
    window.addEventListener('home-erp:maintenance', on);
    return () => window.removeEventListener('home-erp:maintenance', on);
  }, []);
  const { data: maintenance } = useQuery<MaintenanceInfo>({
    queryKey: ['maintenance'],
    queryFn: () => api.get<MaintenanceInfo>('/maintenance'),
    refetchInterval: (q) => (q.state.data?.active || maintenanceHint ? 2000 : 30_000),
    retry: false,
  });
  useEffect(() => {
    if (maintenance && !maintenance.active && maintenanceHint) {
      setMaintenanceHint(false);
      window.location.reload();
    }
  }, [maintenance, maintenanceHint]);

  const { data: me, isLoading, isError, error } = useQuery<Me>({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/auth/me'),
    retry: false,
  });

  const { data: counts } = useQuery<InboxCounts>({
    queryKey: ['inbox-counts'],
    queryFn: () => api.get<InboxCounts>('/inbox/counts'),
    enabled: Boolean(me),
  });

  const { data: instance } = useQuery<InstanceInfo>({
    queryKey: ['instance'],
    queryFn: () => api.get<InstanceInfo>('/instance'),
    enabled: Boolean(me),
  });

  if (maintenance?.active || maintenanceHint || (error instanceof ApiError && error.status === 503)) {
    return <MaintenanceScreen info={maintenance} />;
  }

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
          <NavLink to="/cartoes">Cartões de crédito</NavLink>
          <NavLink to="/beneficios">Cartões alimentação</NavLink>
          <NavLink to="/investimentos">Investimentos</NavLink>
          <NavLink to="/recorrencias">Recorrências</NavLink>
          <NavLink to="/servicos">Contas de serviços</NavLink>
          <NavLink to="/contratos">Contratos</NavLink>
          <NavLink to="/importar">Importar</NavLink>
          {instance?.isInstanceAdmin && <NavLink to="/configuracoes">Configurações</NavLink>}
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
          <Route path="/beneficios" element={<BenefitCardsPage me={me} />} />
          <Route path="/investimentos" element={<InvestmentsPage me={me} />} />
          <Route path="/recorrencias" element={<RecurringPage me={me} />} />
          <Route path="/servicos" element={<UtilitiesPage me={me} />} />
          <Route path="/contratos" element={<ContractsPage me={me} />} />
          <Route path="/importar" element={<ImportPage me={me} />} />
          <Route path="/configuracoes" element={<Navigate to="/configuracoes/backup" replace />} />
          <Route path="/configuracoes/utilizadores" element={<UsersSettingsPage />} />
          <Route path="/configuracoes/backup" element={<BackupPage me={me} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
