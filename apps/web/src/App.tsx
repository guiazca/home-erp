import { OAuthConsentPage } from './platform/pages/OAuthConsentPage';
import { ResetPasswordPage, resetTokenFromUrl } from './platform/pages/ResetPasswordPage';
import { setHouseholdTimeZone } from './lib/format';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Alert, NavMenu, problemMessage } from './ui';
import { navGroupsFor } from './platform/modules/nav-groups';
import { INSTALLABLE_HOMES } from './platform/modules/app-homes';
import { APP_HOMES, HOME_PATH, appOfPath, isAppActive, isPathInScope, menuChoices, startPathFor } from './platform/modules/navigation';
import { installChoices, onlyModule, webAppRoot } from './platform/modules/web-app';
import { ThemeSelect } from './theme/ThemeSelect';
import { accountThemeToApply, applyTheme, installedThemes, storeTheme } from './theme/theme';
import { applyPersonLanguage } from './lib/installation';
import { BrandLogo } from './ui/BrandLogo';
import { FamilyPage } from './platform/pages/FamilyPage';
import { CalendarPage } from './modules/finance/pages/CalendarPage';
import { ProfilePage, START_PAGE_LABELS } from './platform/pages/ProfilePage';
import { AppsPage } from './platform/pages/AppsPage';
import { InstallAppPage } from './platform/pages/InstallAppPage';
import { AppNotActive } from './platform/pages/AppNotActive';
import { api, ApiError, type AppRegistry, type InboxCounts, type InstanceInfo, type MaintenanceInfo, type Me } from './lib/api';
import { LoginPage } from './platform/pages/LoginPage';
import { DashboardPage } from './modules/finance/pages/DashboardPage';
import { AccountsPage } from './modules/finance/pages/AccountsPage';
import { ContractsPage } from './modules/finance/pages/ContractsPage';
import { WarrantiesPage } from './modules/finance/pages/WarrantiesPage';
import { DocumentInboxPage } from './modules/finance/pages/DocumentInboxPage';
import { BenefitCardsPage } from './modules/finance/pages/BenefitCardsPage';
import { InvestmentsPage } from './modules/finance/pages/InvestmentsPage';
import { PriceTrackingPage } from './modules/price-tracking/PriceTrackingPage';
import { VideoDownloadsPage } from './modules/video-downloads/VideoDownloadsPage';
import { FamilyTasksPage } from './modules/family-tasks/FamilyTasksPage';
import { AlertBell } from './platform/alerts/AlertBell';
import { AlertsPage } from './platform/alerts/AlertsPage';
import { FreeOffersPage } from './modules/game-deals/FreeOffersPage';
import { MailAccountsPage } from './modules/mail/MailAccountsPage';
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
import { queryKeys } from './lib/query-keys';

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
      {message} <a href={webAppRoot()}>{t('leaving.reload')}</a>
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
  '/': 'pages.start',
  '/financeiro': 'pages.home',
  '/acompanhamento-precos': 'pages.priceTracking',
  '/jogos-gratis': 'pages.gameDeals',
  '/tarefas': 'pages.familyTasks',
  '/correio': 'pages.mail',
  '/videos': 'pages.videoDownloads',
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
  '/instalar': 'pages.install',
  '/servicos': 'pages.utilities',
  '/contratos': 'pages.contracts',
  '/garantias': 'pages.warranties',
  '/documentos': 'pages.documents',
  '/importar': 'pages.import',
  '/configuracoes/utilizadores': 'pages.users',
  '/configuracoes/backup': 'pages.backup',
};

export function App() {
  const { t } = useTranslation('shell');
  const { t: tc } = useTranslation('common');
  const [leavingReason, setLeavingReason] = useState<'session-ended' | 'cache-restored' | null>(null);
  // The recovery token is read once and removed from the address and history at once (WEB-01-12).
  const [resetToken] = useState(resetTokenFromUrl);
  useEffect(() => {
    if (resetToken) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [resetToken]);
  const left = useRef(false);
  // Once: the screen is emptied first, and then the page is loaded again.
  const leave = useCallback((reason: 'session-ended' | 'cache-restored', load: () => void) => {
    if (left.current) return;
    left.current = true;
    setLeavingReason(reason);
    load();
  }, []);
  // From the root: whoever signs in next starts at their own start page.
  const sessionEnded = useCallback(() => leave('session-ended', () => window.location.replace(webAppRoot())), [leave]);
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
    queryKey: queryKeys.maintenance.all,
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
    queryKey: queryKeys.me.all,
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

  // Applications active on the instance (ADR-0060). Until the list arrives nothing is hidden;
  // the server refuses the routes of an application that is not active either way.
  const { data: appRegistry, isFetched: appsFetched } = useQuery<AppRegistry>({
    queryKey: queryKeys.apps.all,
    queryFn: () => api.get<AppRegistry>('/apps'),
    enabled: Boolean(me),
  });
  const activeApps = useMemo(() => appRegistry?.apps.filter((a) => a.status === 'active').map((a) => a.key), [appRegistry]);
  const financeActive = isAppActive('finance', activeApps);
  // The application the current page belongs to, or null on the home screen and the platform pages.
  const scope = appOfPath(useLocation().pathname);
  // Installed as an app of a single module: the others are not shown here.
  const only = onlyModule();
  // In a one-module application the bell and the list show only that module's alerts.
  const inScope = only === null ? null : (link: string) => isPathInScope(link, only);

  const { data: counts, isError: countsError } = useQuery<InboxCounts>({
    queryKey: queryKeys.inboxCounts.all,
    queryFn: () => api.get<InboxCounts>('/finance/inbox/counts'),
    // The count belongs to Finance: it is asked only inside Finance, and only while Finance is on.
    enabled: Boolean(me) && appsFetched && financeActive && scope === 'finance',
  });

  const { data: instance } = useQuery<InstanceInfo>({
    queryKey: queryKeys.instance.all,
    queryFn: () => api.get<InstanceInfo>('/instance'),
    enabled: Boolean(me),
  });

  // The theme saved on the account follows the person to this device, once per session.
  const themeApplied = useRef(false);
  useEffect(() => {
    if (!me || themeApplied.current) return;
    themeApplied.current = true;
    const theme = accountThemeToApply(me.preferences?.theme, installedThemes());
    if (theme) {
      storeTheme(theme);
      applyTheme(theme);
    }
  }, [me]);
  // The language of the person who is signed in (ADR-0064); without one, the installation's.
  useEffect(() => {
    applyPersonLanguage(me?.language ?? null);
  }, [me?.language]);
  // Preferred start page: applied once, only when the app is opened at the root, so
  // the Dashboard link and deep links keep working. Unknown pages fall back to it.
  const location = useLocation();
  const navigate = useNavigate();
  const startApplied = useRef(false);
  useEffect(() => {
    // After the applications answered (or failed to): a start page of an application that is
    // off must not be opened just because the list had not arrived yet.
    if (!me || !appsFetched || startApplied.current) return;
    startApplied.current = true;
    // Only a page whose module the person still sees (not hidden in the profile).
    const start = startPathFor(me.preferences?.startPage ?? null, {
      readOnly: Boolean(me.readOnly),
      instanceAdmin: false,
      hiddenModules: me.preferences?.hiddenModules,
      activeApps,
    });
    if (!only && location.pathname === '/' && start && start in START_PAGE_LABELS) {
      void navigate(start, { replace: true });
    }
  }, [me, appsFetched, activeApps, only, location.pathname, navigate]);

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
      if (asking || left.current || !queryClient.getQueryData(queryKeys.me.all)) return;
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

  // The home screen and the pages of other modules belong to the whole app.
  if (only && (location.pathname === HOME_PATH || (scope !== null && !isPathInScope(location.pathname, only)))) {
    return <Navigate to={INSTALLABLE_HOMES[only] ?? HOME_PATH} replace />;
  }

  // A page of an application waits for the list of applications, so that it never asks the
  // server for something that is switched off. The server refuses those routes either way.
  const appPage = (app: string, page: ReactElement): ReactElement => {
    if (!appsFetched) return <div className="empty">{tc('loading')}</div>;
    if (isAppActive(app, activeApps)) return page;
    return <AppNotActive app={app} canManage={Boolean(appRegistry?.canManage)} modulesHref={only ? '/' : undefined} />;
  };

  // The menu belongs to where the person is: inside an application, only that application;
  // on the home screen and the platform pages, only the platform.
  const appGroups = navGroupsFor(
    {
      readOnly: Boolean(me.readOnly),
      instanceAdmin: Boolean(instance?.isInstanceAdmin),
      hiddenModules: me.preferences?.hiddenModules,
      activeApps,
      scope: only ?? scope,
    },
    {
      attention:
        counts && counts.open > 0 ? (
          <span
            className={`badge ${counts.high > 0 ? 'badge--negative' : 'badge--warning'}`}
            aria-label={t('nav.attentionCount', { total: counts.open })}
          >
            {counts.open}
          </span>
        ) : countsError ? (
          <span className="badge badge--warning" aria-label={t('nav.attentionUnavailable')} title={t('nav.attentionUnavailableHint')}>
            !
          </span>
        ) : undefined,
    },
    t,
  );
  // Everywhere but the home screen, the first entry is the way back to it. An app of one module has none.
  const navGroups =
    only || location.pathname === HOME_PATH
      ? appGroups
      : [{ title: t('nav.groups.switch'), links: [{ to: HOME_PATH, label: t('nav.links.allApps') }] }, ...appGroups];

  return (
    <div className="app">
      <a className="skip-link" href="#conteudo">
        {t('skipLink')}
      </a>
      <aside className="sidebar">
        <div>
          <div className="sidebar__brand">
            <BrandLogo size={26} withWordmark />
            <AlertBell inScope={inScope} />
          </div>
          <div className="sidebar__household">{me.household.name}</div>
        </div>
        <NavMenu groups={navGroups} />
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
          {/* The home screen: the person picks the application to enter. */}
          <Route path="/" element={<AppsPage homes={APP_HOMES} />} />
          <Route path="/financeiro" element={appPage('finance', <DashboardPage me={me} />)} />
          <Route path="/atencao" element={appPage('finance', <InboxPage me={me} />)} />
          <Route path="/transacoes" element={appPage('finance', <TransactionsPage me={me} />)} />
          <Route path="/contas" element={appPage('finance', <AccountsPage me={me} />)} />
          <Route path="/relatorio" element={appPage('finance', <ReportPage me={me} />)} />
          <Route path="/relatorio-anual" element={appPage('finance', <AnnualReportPage me={me} />)} />
          <Route path="/conciliacao" element={appPage('finance', <TransferPairingPage me={me} />)} />
          <Route path="/regras" element={appPage('finance', <RulesPage me={me} />)} />
          <Route path="/cambio" element={appPage('finance', <RatesPage me={me} />)} />
          <Route path="/orcamento" element={appPage('finance', <BudgetPage me={me} />)} />
          <Route path="/cartoes" element={appPage('finance', <CardsPage me={me} />)} />
          <Route path="/beneficios" element={appPage('finance', <BenefitCardsPage me={me} />)} />
          <Route path="/investimentos" element={appPage('finance', <InvestmentsPage me={me} />)} />
          <Route path="/acompanhamento-precos" element={appPage('price-tracking', <PriceTrackingPage me={me} />)} />
          <Route path="/jogos-gratis" element={appPage('game-deals', <FreeOffersPage me={me} />)} />
          <Route path="/tarefas" element={appPage('family-tasks', <FamilyTasksPage me={me} />)} />
          <Route path="/alertas" element={<AlertsPage inScope={inScope} />} />
          <Route path="/correio" element={appPage('mail', <MailAccountsPage me={me} />)} />
          <Route path="/videos" element={appPage('video-downloads', <VideoDownloadsPage me={me} />)} />
          <Route path="/recorrencias" element={appPage('finance', <RecurringPage me={me} />)} />
          <Route path="/familia" element={<FamilyPage me={me} />} />
          <Route path="/calendario" element={appPage('finance', <CalendarPage me={me} />)} />
          <Route path="/oauth/consent" element={<OAuthConsentPage />} />
          <Route
            path="/perfil"
            element={
              <ProfilePage
                me={me}
                installChoices={installChoices(activeApps)}
                root={webAppRoot()}
                menuModules={menuChoices({ readOnly: Boolean(me.readOnly), activeApps }).map((m) => ({ id: m.id, label: t(m.labelKey) }))}
              />
            }
          />
          <Route path="/instalar" element={<InstallAppPage module={only} />} />
          <Route path="/servicos" element={appPage('finance', <UtilitiesPage me={me} />)} />
          <Route path="/contratos" element={appPage('finance', <ContractsPage me={me} />)} />
          <Route path="/garantias" element={appPage('finance', <WarrantiesPage me={me} />)} />
          <Route path="/documentos" element={appPage('finance', <DocumentInboxPage me={me} />)} />
          <Route path="/importar" element={appPage('finance', <ImportPage me={me} />)} />
          <Route path="/configuracoes" element={<Navigate to="/configuracoes/backup" replace />} />
          <Route path="/configuracoes/utilizadores" element={<UsersSettingsPage me={me} />} />
          <Route path="/configuracoes/backup" element={<BackupPage me={me} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
