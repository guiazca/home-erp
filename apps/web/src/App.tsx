import { OAuthConsentPage } from './platform/pages/OAuthConsentPage';
import { ResetPasswordPage, resetTokenFromUrl } from './platform/pages/ResetPasswordPage';
import { setHouseholdTimeZone } from './lib/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Alert, NavMenu, problemMessage } from './ui';
import { ThemeSelect } from './theme/ThemeSelect';
import { BrandLogo } from './ui/BrandLogo';
import { FamilyPage } from './platform/pages/FamilyPage';
import { CalendarPage } from './modules/finance/pages/CalendarPage';
import { ProfilePage, START_PAGE_KEYS } from './platform/pages/ProfilePage';
import { api, ApiError, type InboxCounts, type InstanceInfo, type MaintenanceInfo, type Me } from './lib/api';
import { LoginPage } from './platform/pages/LoginPage';
import { DashboardPage } from './modules/finance/pages/DashboardPage';
import { AccountsPage } from './modules/finance/pages/AccountsPage';
import { ContractsPage } from './modules/finance/pages/ContractsPage';
import { DocumentInboxPage } from './modules/finance/pages/DocumentInboxPage';
import { BenefitCardsPage } from './modules/finance/pages/BenefitCardsPage';
import { InvestmentsPage } from './modules/finance/pages/InvestmentsPage';
import { TransactionsPage } from './modules/finance/pages/TransactionsPage';
import { CardsPage } from './modules/finance/pages/CardsPage';
import { InboxPage } from './modules/finance/pages/InboxPage';
import { ImportPage } from './modules/finance/pages/ImportPage';
import { BudgetPage } from './modules/finance/pages/BudgetPage';
import { ReportPage } from './modules/finance/pages/ReportPage';
import { RatesPage } from './modules/finance/pages/RatesPage';
import { RulesPage } from './modules/finance/pages/RulesPage';
import { AnnualReportPage } from './modules/finance/pages/AnnualReportPage';
import { TransferPairingPage } from './modules/finance/pages/TransferPairingPage';
import { BackupPage } from './platform/pages/BackupPage';
import { UsersSettingsPage } from './platform/pages/UsersSettingsPage';
import { RecurringPage } from './modules/finance/pages/RecurringPage';
import { UtilitiesPage } from './modules/finance/pages/UtilitiesPage';

/**
 * Restauro em curso: a API recusa tudo com 503 e o ecrã normal não faz sentido
 * (nem sequer o de login). Consulta um estado público, sem base de dados.
 */
function MaintenanceScreen({ info }: { info?: MaintenanceInfo }) {
  const { t } = useTranslation('shell');
  return (
    <div className="auth">
      <div className="card auth__box stack" role="status" aria-live="polite">
        <h1 style={{ margin: 0 }}>{t('maintenance.title')}</h1>
        <p style={{ margin: 0 }}>{t('maintenance.body', { phase: info?.phase ?? t('maintenance.phaseUnknown') })}</p>
        <p className="muted small" style={{ margin: 0 }}>
          <Trans ns="shell" i18nKey="maintenance.hint" components={{ code: <code /> }} />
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
  const { t } = useTranslation('shell');
  const message = reason === 'cache-restored' ? t('leaving.reloading') : t('leaving.ended');
  return (
    <div className="empty" role="status">
      {message} <a href="/">{t('leaving.reload')}</a>
    </div>
  );
}

/**
 * The session could not be checked: the server did not answer. Not the login
 * form, which offers to create an account (UI-004).
 */
function ConnectionScreen({ error }: { error: unknown }) {
  const { t } = useTranslation('shell');
  return (
    <div className="card" style={{ maxWidth: 480, margin: 'var(--space-6) auto' }}>
      <Alert>{`${t('connection.failed')} ${problemMessage(error) ?? ''}`.trim()}</Alert>
      <button type="button" onClick={() => window.location.reload()}>
        {t('connection.retry')}
      </button>
    </div>
  );
}

/** Says it is signed out only when the server no longer accepts the session. */
function SignOut({ onSignedOut }: { onSignedOut: () => void }) {
  const { t } = useTranslation('shell');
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
        {t('signOut.button')}
      </button>
      {logout.isError && <Alert>{t('signOut.failed')}</Alert>}
    </div>
  );
}

/** Title of each page (catalog key under `pages`), shown in the document title (QA-001 UI-011). */
const PAGE_TITLE_KEYS: Record<string, string> = {
  '/': 'pages.home',
  '/atencao': 'pages.attention',
  '/transacoes': 'pages.transactions',
  '/contas': 'pages.accounts',
  '/relatorio': 'pages.report',
  '/relatorio-anual': 'pages.annualReport',
  '/conciliacao': 'pages.reconcile',
  '/regras': 'pages.rules',
  '/cambio': 'pages.rates',
  '/orcamento': 'pages.budget',
  '/cartoes': 'pages.cards',
  '/beneficios': 'pages.benefitCards',
  '/investimentos': 'pages.investments',
  '/recorrencias': 'pages.recurring',
  '/familia': 'pages.family',
  '/calendario': 'pages.calendar',
  '/perfil': 'pages.profile',
  '/servicos': 'pages.utilities',
  '/contratos': 'pages.contracts',
  '/documentos': 'pages.documents',
  '/importar': 'pages.import',
  '/configuracoes/utilizadores': 'pages.users',
  '/configuracoes/backup': 'pages.backup',
};

export function App() {
  const { t } = useTranslation('shell');
  const { t: tc } = useTranslation('common');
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

  const {
    data: me,
    isLoading,
    isError,
    error,
  } = useQuery<Me | null>({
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
    queryFn: () => api.get<InboxCounts>('/finance/inbox/counts'),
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
    if (location.pathname === '/' && start && start !== '/' && start in START_PAGE_KEYS) {
      void navigate(start, { replace: true });
    }
  }, [me, location.pathname, navigate]);

  // Each page names itself in the title, so tabs and history tell the pages apart (QA-001 UI-011).
  useEffect(() => {
    const page = PAGE_TITLE_KEYS[location.pathname];
    document.title = page ? t('documentTitle', { page: t(page) }) : tc('brand');
  }, [location.pathname, t, tc]);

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
    return <div className="empty">{tc('loading')}</div>;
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
        {t('skipLink')}
      </a>
      <aside className="sidebar">
        <div>
          <div className="sidebar__brand">
            <BrandLogo size={26} withWordmark />
          </div>
          <div className="sidebar__household">{me.household.name}</div>
        </div>
        <NavMenu
          groups={[
            {
              title: t('nav.groups.today'),
              links: [
                { to: '/', label: t('nav.links.dashboard') },
                {
                  to: '/atencao',
                  label: t('nav.links.attention'),
                  badge:
                    counts && counts.open > 0 ? (
                      <span
                        className={`badge ${counts.high > 0 ? 'badge--negative' : 'badge--warning'}`}
                        aria-label={t('nav.attentionCount', { total: counts.open })}
                      >
                        {counts.open}
                      </span>
                    ) : countsError ? (
                      <span
                        className="badge badge--warning"
                        aria-label={t('nav.attentionUnavailable')}
                        title={t('nav.attentionUnavailableHint')}
                      >
                        !
                      </span>
                    ) : undefined,
                },
                { to: '/calendario', label: t('nav.links.calendar') },
                { to: '/transacoes', label: t('nav.links.transactions') },
                { to: '/importar', label: t('nav.links.import') },
                { to: '/conciliacao', label: t('nav.links.reconcile') },
              ],
            },
            {
              title: t('nav.groups.money'),
              links: [
                { to: '/contas', label: t('nav.links.accounts') },
                { to: '/cartoes', label: t('nav.links.cards') },
                { to: '/beneficios', label: t('nav.links.benefitCards') },
                { to: '/investimentos', label: t('nav.links.investments') },
              ],
            },
            {
              title: t('nav.groups.commitments'),
              links: [
                { to: '/recorrencias', label: t('nav.links.recurring') },
                { to: '/servicos', label: t('nav.links.utilities') },
                { to: '/contratos', label: t('nav.links.contracts') },
                { to: '/documentos', label: t('nav.links.documents') },
                { to: '/orcamento', label: t('nav.links.budget') },
              ],
            },
            {
              title: t('nav.groups.analysis'),
              links: [
                { to: '/relatorio', label: t('nav.links.report') },
                { to: '/relatorio-anual', label: t('nav.links.annualReport') },
              ],
            },
            {
              title: t('nav.groups.home'),
              links: [
                { to: '/familia', label: t('nav.links.family') },
                { to: '/perfil', label: t('nav.links.profile') },
                { to: '/regras', label: t('nav.links.rules') },
                { to: '/cambio', label: t('nav.links.rates') },
                ...(instance?.isInstanceAdmin ? [{ to: '/configuracoes', label: t('nav.links.settings') }] : []),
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
            <Trans ns="shell" i18nKey="readOnly" components={{ strong: <strong /> }} />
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
          <Route path="/oauth/consent" element={<OAuthConsentPage />} />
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
