import { ResetPasswordPage, resetTokenFromUrl } from './pages/ResetPasswordPage';
import { setHouseholdTimeZone } from './lib/format';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Alert, NavMenu } from './ui';
import { FamilyPage } from './pages/FamilyPage';
import { CalendarPage } from './pages/CalendarPage';
import { ProfilePage, START_PAGE_LABELS } from './pages/ProfilePage';
import { api, ApiError, sessionChanged, type InboxCounts, type InstanceInfo, type MaintenanceInfo, type Me } from './lib/api';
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
          Esta página atualiza-se sozinha. Normalmente demora alguns minutos. Se não desaparecer, o restauro falhou e o
          sistema fica bloqueado de propósito: quem administra o servidor tem de seguir «Recuperação sem a API»
          (<code>deploy/scripts/recover.sh</code>). Não é possível desbloquear pelo browser.
        </p>
      </div>
    </div>
  );
}

/**
 * Leaves nothing of the session in this page and shows the login screen. Done in
 * memory, without loading a new page, so that going back inside it cannot bring
 * one of its screens back as it was. Pages loaded before this one are covered by
 * the `pageshow` handler in App.
 */
async function forgetSession(queryClient: QueryClient): Promise<void> {
  sessionChanged();
  // First, or an answer still on its way would put data back.
  await queryClient.cancelQueries();
  queryClient.setQueryData(['me'], null);
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
  queryClient.getMutationCache().clear();
}

/** Says it is signed out only when the server no longer accepts the session. */
function SignOut({ onSignedOut }: { onSignedOut: () => Promise<void> }) {
  const logout = useMutation({
    mutationFn: async () => {
      try {
        await api.post('/auth/logout');
      } catch (error) {
        // 401: the session had already ended.
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    },
    onSuccess: onSignedOut,
  });
  return (
    <div>
      <button type="button" className="secondary" disabled={logout.isPending} onClick={() => logout.mutate()}>
        Terminar sessão
      </button>
      {logout.isError && (
        <Alert>Não foi possível terminar a sessão. A sessão continua aberta: tente de novo.</Alert>
      )}
    </div>
  );
}

export function App() {
  // A page restored from the browser's back/forward cache comes back exactly as
  // it was, data included, whatever happened to the session since: load it again.
  useEffect(() => {
    const on = (event: Event) => {
      if (!(event as PageTransitionEvent).persisted) return;
      // The old page stays on screen until the server answers: show nothing of it.
      document.documentElement.style.visibility = 'hidden';
      window.location.reload();
    };
    window.addEventListener('pageshow', on);
    return () => window.removeEventListener('pageshow', on);
  }, []);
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

  const { data: me, isLoading, isError, error } = useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/auth/me'),
    retry: false,
  });
  // Before any page renders: forms take their default dates from it.
  setHouseholdTimeZone(me?.household.timezone);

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

  // Preferred start page: applied once, only when the app is opened at the root, so
  // the Dashboard link and deep links keep working. Unknown pages fall back to it.
  const location = useLocation();
  const navigate = useNavigate();
  const startApplied = useRef(false);
  useEffect(() => {
    if (!me || startApplied.current) return;
    startApplied.current = true;
    const start = me.preferences?.startPage;
    if (location.pathname === '/' && start && start !== '/' && start in START_PAGE_LABELS) {
      void navigate(start, { replace: true });
    }
  }, [me, location.pathname, navigate]);

  const queryClient = useQueryClient();
  // The session was revoked or expired: whatever request found out, leave.
  useEffect(() => {
    const on = () => {
      // Only while signed in: a wrong password also answers 401.
      if (queryClient.getQueryData(['me'])) void forgetSession(queryClient);
    };
    window.addEventListener('home-erp:unauthorized', on);
    return () => window.removeEventListener('home-erp:unauthorized', on);
  }, [queryClient]);

  const signedOut = async () => {
    await forgetSession(queryClient);
    // The next person to sign in starts at their own start page.
    startApplied.current = false;
    await navigate('/', { replace: true });
  };

  // A recovery link works whether or not this browser has a session.
  const resetToken = resetTokenFromUrl();
  if (resetToken) return <ResetPasswordPage token={resetToken} />;

  if (maintenance?.active || maintenanceHint || (error instanceof ApiError && error.status === 503)) {
    return <MaintenanceScreen info={maintenance} />;
  }

  if (isLoading) {
    return <div className="empty">A carregar…</div>;
  }

  if (isError || !me) {
    return <LoginPage />;
  }

  // The personal format preference only changes how numbers and dates are shown.
  const view: Me = me.preferences?.language ? { ...me, household: { ...me.household, locale: me.preferences.language } } : me;

  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <div className="sidebar__brand">Home ERP</div>
          <div className="sidebar__household">{me.household.name}</div>
        </div>
        <NavMenu
          groups={[
            {
              title: 'Dia a dia',
              links: [
                { to: '/', label: 'Dashboard' },
                {
                  to: '/atencao',
                  label: 'Precisa de atenção',
                  badge:
                    counts && counts.open > 0 ? (
                      <span className={`badge ${counts.high > 0 ? 'badge--negative' : 'badge--warning'}`} aria-label={`${counts.open} itens por rever`}>
                        {counts.open}
                      </span>
                    ) : undefined,
                },
                { to: '/calendario', label: 'Calendário' },
                { to: '/transacoes', label: 'Transações' },
                { to: '/importar', label: 'Importar' },
                { to: '/conciliacao', label: 'Conciliar' },
              ],
            },
            {
              title: 'Dinheiro',
              links: [
                { to: '/contas', label: 'Contas' },
                { to: '/cartoes', label: 'Cartões de crédito' },
                { to: '/beneficios', label: 'Cartões alimentação' },
                { to: '/investimentos', label: 'Investimentos' },
              ],
            },
            {
              title: 'Compromissos',
              links: [
                { to: '/recorrencias', label: 'Recorrências' },
                { to: '/servicos', label: 'Contas de serviços' },
                { to: '/contratos', label: 'Contratos' },
                { to: '/orcamento', label: 'Orçamento' },
              ],
            },
            {
              title: 'Análise',
              links: [
                { to: '/relatorio', label: 'Relatório' },
                { to: '/relatorio-anual', label: 'Relatório anual' },
              ],
            },
            {
              title: 'Casa',
              links: [
                { to: '/familia', label: 'Família' },
                { to: '/perfil', label: 'O meu perfil' },
                { to: '/regras', label: 'Regras' },
                { to: '/cambio', label: 'Câmbio' },
                ...(instance?.isInstanceAdmin ? [{ to: '/configuracoes', label: 'Configurações' }] : []),
              ],
            },
          ]}
        />
        <SignOut onSignedOut={signedOut} />
      </aside>

      <main className="main">
        {me.readOnly && (
          <div className="alert alert--info" role="status">
            O seu acesso é <strong>só de leitura</strong>: pode consultar tudo, mas não alterar os dados do agregado.
          </div>
        )}
        <Routes>
          <Route path="/" element={<DashboardPage me={view} />} />
          <Route path="/atencao" element={<InboxPage me={view} />} />
          <Route path="/transacoes" element={<TransactionsPage me={view} />} />
          <Route path="/contas" element={<AccountsPage me={view} />} />
          <Route path="/relatorio" element={<ReportPage me={view} />} />
          <Route path="/relatorio-anual" element={<AnnualReportPage me={view} />} />
          <Route path="/conciliacao" element={<TransferPairingPage me={view} />} />
          <Route path="/regras" element={<RulesPage me={view} />} />
          <Route path="/cambio" element={<RatesPage me={view} />} />
          <Route path="/orcamento" element={<BudgetPage me={view} />} />
          <Route path="/cartoes" element={<CardsPage me={view} />} />
          <Route path="/beneficios" element={<BenefitCardsPage me={view} />} />
          <Route path="/investimentos" element={<InvestmentsPage me={view} />} />
          <Route path="/recorrencias" element={<RecurringPage me={view} />} />
          <Route path="/familia" element={<FamilyPage />} />
          <Route path="/calendario" element={<CalendarPage me={view} />} />
          <Route path="/perfil" element={<ProfilePage me={me} />} />
          <Route path="/servicos" element={<UtilitiesPage me={view} />} />
          <Route path="/contratos" element={<ContractsPage me={view} />} />
          <Route path="/importar" element={<ImportPage me={view} />} />
          <Route path="/configuracoes" element={<Navigate to="/configuracoes/backup" replace />} />
          <Route path="/configuracoes/utilizadores" element={<UsersSettingsPage />} />
          <Route path="/configuracoes/backup" element={<BackupPage me={view} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
