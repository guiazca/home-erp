import { ResetPasswordPage, resetTokenFromUrl } from './pages/ResetPasswordPage';
import { setHouseholdTimeZone } from './lib/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Alert, NavMenu, problemMessage } from './ui';
import { ThemeSelect } from './theme/ThemeSelect';
import { BrandLogo } from './ui/BrandLogo';
import { FamilyPage } from './pages/FamilyPage';
import { CalendarPage } from './pages/CalendarPage';
import { ProfilePage, START_PAGE_LABELS } from './pages/ProfilePage';
import { api, ApiError, type InboxCounts, type InstanceInfo, type MaintenanceInfo, type Me } from './lib/api';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AccountsPage } from './pages/AccountsPage';
import { ContractsPage } from './pages/ContractsPage';
import { DocumentInboxPage } from './pages/DocumentInboxPage';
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
 * A session that ends takes the page with it: loading it again leaves no cached
 * data, and no request of that session whose answer the next one could receive.
 * Trying to clear all that in memory failed three rounds of QA. Shown while the
 * browser loads, and with a way on if that stalls or is stopped.
 */
function LeavingScreen({ reason = 'session-ended' }: { reason?: 'session-ended' | 'cache-restored' } = {}) {
  const message = reason === 'cache-restored' ? 'A carregar de novo…' : 'A sessão terminou. A carregar de novo…';
  return (
    <div className="empty" role="status">
      {message} <a href="/">Recarregar</a>
    </div>
  );
}

/**
 * The session could not be checked: the server did not answer. Not the login
 * form, which offers to create an account (UI-004).
 */
function ConnectionScreen({ error }: { error: unknown }) {
  return (
    <div className="card" style={{ maxWidth: 480, margin: 'var(--space-6) auto' }}>
      <Alert>{`Não foi possível verificar a sessão. ${problemMessage(error) ?? ''}`.trim()}</Alert>
      <button type="button" onClick={() => window.location.reload()}>
        Tentar novamente
      </button>
    </div>
  );
}

/** Says it is signed out only when the server no longer accepts the session. */
function SignOut({ onSignedOut }: { onSignedOut: () => void }) {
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
    networkMode: 'always',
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

/** Title of each page, shown in the document title (QA-001 UI-011). */
const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/atencao': 'Precisa de atenção',
  '/transacoes': 'Transações',
  '/contas': 'Contas',
  '/relatorio': 'Relatório mensal',
  '/relatorio-anual': 'Relatório anual',
  '/conciliacao': 'Conciliação',
  '/regras': 'Regras',
  '/cambio': 'Câmbio',
  '/orcamento': 'Orçamento',
  '/cartoes': 'Cartões',
  '/beneficios': 'Cartões alimentação',
  '/investimentos': 'Investimentos',
  '/recorrencias': 'Recorrências',
  '/familia': 'Família',
  '/calendario': 'Calendário',
  '/perfil': 'O meu perfil',
  '/servicos': 'Serviços',
  '/contratos': 'Contratos',
  '/documentos': 'Documentos por rever',
  '/importar': 'Importar',
  '/configuracoes/utilizadores': 'Utilizadores',
  '/configuracoes/backup': 'Backup',
};

export function App() {
  const [leavingReason, setLeavingReason] = useState<'session-ended' | 'cache-restored' | null>(null);
  const left = useRef(false);
  // Once: the screen is emptied first, and then the page is loaded again.
  const leave = useCallback((reason: 'session-ended' | 'cache-restored', load: () => void) => {
    if (left.current) return;
    left.current = true;
    setLeavingReason(reason);
    load();
  }, []);
  // From the root: whoever signs in next starts at their own start page.
  const sessionEnded = useCallback(() => leave('session-ended', () => window.location.replace('/')), [leave]);
  // A page restored from the browser's back/forward cache comes back exactly as
  // it was, data included, whatever happened to the session since: load it again.
  useEffect(() => {
    const on = (event: Event) => {
      if ((event as PageTransitionEvent).persisted) leave('cache-restored', () => window.location.reload());
    };
    window.addEventListener('pageshow', on);
    return () => window.removeEventListener('pageshow', on);
  }, [leave]);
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
  // If a refetch of 'me' returns 401 while we have cached data, end the session directly
  // to prevent the next person from seeing the previous person's data.
  useEffect(() => {
    if (isError && error instanceof ApiError && error.status === 401 && me && !left.current) {
      sessionEnded();
    }
  }, [isError, error, me, sessionEnded]);
  // Before any page renders: forms take their default dates from it.
  setHouseholdTimeZone(me?.household.timezone);

  const { data: counts, isError: countsError } = useQuery<InboxCounts>({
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

  // Each page names itself in the title, so tabs and history tell the pages apart (QA-001 UI-011).
  useEffect(() => {
    const page = PAGE_TITLES[location.pathname];
    document.title = page ? `${page} · Home ERP` : 'Home ERP';
  }, [location.pathname]);

  const queryClient = useQueryClient();
  // The session may have been revoked or have expired: whatever request found
  // out, ask. Only a session that really ended is left, so that one route that
  // keeps answering 401 cannot make the page load again and again.
  useEffect(() => {
    let asking = false;
    const on = () => {
      // Only while signed in: a wrong password also answers 401.
      if (asking || left.current || !queryClient.getQueryData(['me'])) return;
      asking = true;
      // Not through api.get: this question must not raise the event it answers.
      fetch('/api/v1/auth/me', { credentials: 'include' })
        .then((response) => {
          if (response.status === 401) sessionEnded();
        })
        // No answer: nothing is known, and the next request asks again.
        .catch(() => undefined)
        .finally(() => {
          asking = false;
        });
    };
    window.addEventListener('home-erp:unauthorized', on);
    return () => window.removeEventListener('home-erp:unauthorized', on);
  }, [queryClient, sessionEnded]);

  if (leavingReason) return <LeavingScreen reason={leavingReason} />;

  // A recovery link works whether or not this browser has a session.
  const resetToken = resetTokenFromUrl();
  if (resetToken) return <ResetPasswordPage token={resetToken} />;

  if (maintenance?.active || maintenanceHint || (error instanceof ApiError && error.status === 503)) {
    return <MaintenanceScreen info={maintenance} />;
  }

  if (isLoading) {
    return <div className="empty">A carregar…</div>;
  }

  // 401 is the answer of a server that has no session for this browser: the login form.
  if (isError && !(error instanceof ApiError && error.status === 401)) {
    return <ConnectionScreen error={error} />;
  }
  if (!me) {
    return <LoginPage />;
  }

  // The personal format preference only changes how numbers and dates are shown.
  const view: Me = me.preferences?.language ? { ...me, household: { ...me.household, locale: me.preferences.language } } : me;

  return (
    <div className="app">
      <a className="skip-link" href="#conteudo">
        Saltar para o conteúdo
      </a>
      <aside className="sidebar">
        <div>
          <div className="sidebar__brand">
            <BrandLogo size={20} withWordmark />
          </div>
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
                    ) : countsError ? (
                      <span className="badge badge--warning" aria-label="Contagem de itens por rever indisponível" title="Não foi possível obter a contagem">
                        !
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
                { to: '/documentos', label: 'Documentos por rever' },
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
        <ThemeSelect />
        <SignOut onSignedOut={sessionEnded} />
      </aside>

      <main className="main" id="conteudo" tabIndex={-1}>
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
          <Route path="/familia" element={<FamilyPage me={view} />} />
          <Route path="/calendario" element={<CalendarPage me={view} />} />
          <Route path="/perfil" element={<ProfilePage me={me} />} />
          <Route path="/servicos" element={<UtilitiesPage me={view} />} />
          <Route path="/contratos" element={<ContractsPage me={view} />} />
          <Route path="/documentos" element={<DocumentInboxPage me={view} />} />
          <Route path="/importar" element={<ImportPage me={view} />} />
          <Route path="/configuracoes" element={<Navigate to="/configuracoes/backup" replace />} />
          <Route path="/configuracoes/utilizadores" element={<UsersSettingsPage me={view} />} />
          <Route path="/configuracoes/backup" element={<BackupPage me={view} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
