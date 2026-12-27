/**
 * Registo dos módulos da navegação principal. Um módulo aparece no menu se a pessoa
 * puder abri-lo; a visibilidade é só apresentação: o servidor continua a decidir o acesso
 * a cada página e a cada dado.
 */

export const NAV_GROUP_ORDER = ['today', 'money', 'commitments', 'analysis', 'home'] as const;
export type NavGroupId = (typeof NAV_GROUP_ORDER)[number];

export interface ModuleEntry {
  id: string;
  group: NavGroupId;
  path: string;
  labelKey: string;
  /** `write`: só quem pode escrever vê o módulo no menu (espelha `startPagesFor` no servidor). */
  access: 'read' | 'write';
  /** Só a administração da instalação vê o módulo. */
  instanceAdminOnly?: boolean;
  /** Nunca escondido pela pessoa: a página de perfil é o caminho de volta às escolhas. */
  alwaysVisible?: boolean;
  /**
   * Key of the application the module belongs to (ADR-0060). Absent: it belongs to the
   * platform and is there whatever applications the instance has.
   */
  app?: string;
}

export const MODULES: readonly ModuleEntry[] = [
  { id: 'dashboard', group: 'today', path: '/financeiro', labelKey: 'nav.links.dashboard', access: 'read', app: 'finance' },
  { id: 'attention', group: 'today', path: '/atencao', labelKey: 'nav.links.attention', access: 'read', app: 'finance' },
  { id: 'calendar', group: 'today', path: '/calendario', labelKey: 'nav.links.calendar', access: 'read', app: 'finance' },
  { id: 'transactions', group: 'today', path: '/transacoes', labelKey: 'nav.links.transactions', access: 'read', app: 'finance' },
  { id: 'import', group: 'today', path: '/importar', labelKey: 'nav.links.import', access: 'write', app: 'finance' },
  { id: 'reconcile', group: 'today', path: '/conciliacao', labelKey: 'nav.links.reconcile', access: 'read', app: 'finance' },
  { id: 'accounts', group: 'money', path: '/contas', labelKey: 'nav.links.accounts', access: 'read', app: 'finance' },
  { id: 'cards', group: 'money', path: '/cartoes', labelKey: 'nav.links.cards', access: 'read', app: 'finance' },
  { id: 'benefit-cards', group: 'money', path: '/beneficios', labelKey: 'nav.links.benefitCards', access: 'read', app: 'finance' },
  { id: 'investments', group: 'money', path: '/investimentos', labelKey: 'nav.links.investments', access: 'read', app: 'finance' },
  { id: 'recurring', group: 'commitments', path: '/recorrencias', labelKey: 'nav.links.recurring', access: 'read', app: 'finance' },
  { id: 'utilities', group: 'commitments', path: '/servicos', labelKey: 'nav.links.utilities', access: 'read', app: 'finance' },
  { id: 'contracts', group: 'commitments', path: '/contratos', labelKey: 'nav.links.contracts', access: 'read', app: 'finance' },
  { id: 'documents', group: 'commitments', path: '/documentos', labelKey: 'nav.links.documents', access: 'read', app: 'finance' },
  { id: 'budget', group: 'commitments', path: '/orcamento', labelKey: 'nav.links.budget', access: 'read', app: 'finance' },
  { id: 'report', group: 'analysis', path: '/relatorio', labelKey: 'nav.links.report', access: 'read', app: 'finance' },
  { id: 'annual-report', group: 'analysis', path: '/relatorio-anual', labelKey: 'nav.links.annualReport', access: 'read', app: 'finance' },
  { id: 'family', group: 'home', path: '/familia', labelKey: 'nav.links.family', access: 'read' },
  { id: 'profile', group: 'home', path: '/perfil', labelKey: 'nav.links.profile', access: 'read', alwaysVisible: true },
  { id: 'rules', group: 'home', path: '/regras', labelKey: 'nav.links.rules', access: 'read', app: 'finance' },
  { id: 'rates', group: 'home', path: '/cambio', labelKey: 'nav.links.rates', access: 'read', app: 'finance' },
  {
    id: 'settings',
    group: 'home',
    path: '/configuracoes',
    labelKey: 'nav.links.settings',
    access: 'read',
    instanceAdminOnly: true,
  },
  {
    id: 'price-tracking',
    group: 'today',
    path: '/acompanhamento-precos',
    labelKey: 'nav.links.priceTracking',
    access: 'read',
    app: 'price-tracking',
  },
  {
    id: 'game-deals',
    group: 'today',
    path: '/jogos-gratis',
    labelKey: 'nav.links.gameDeals',
    access: 'read',
    app: 'game-deals',
  },
  { id: 'mail', group: 'today', path: '/correio', labelKey: 'nav.links.mail', access: 'read', app: 'mail' },
];

export interface NavViewer {
  readOnly: boolean;
  instanceAdmin: boolean;
  /** Module ids the person hid in their profile. Unknown ids are ignored. */
  hiddenModules?: readonly string[];
  /**
   * Keys of the applications active on the instance. Absent while the list is not known: nothing
   * is hidden then, and the server still refuses what it must.
   */
  activeApps?: readonly string[];
  /**
   * Which part of the system the menu is for: an application key shows only that application,
   * `null` only the platform. Absent: everything the person may see.
   */
  scope?: string | null;
}

/** The first screen of each application that has screens, by application key. */
export const APP_HOMES: Readonly<Record<string, string>> = {
  finance: '/financeiro',
  'price-tracking': '/acompanhamento-precos',
  'game-deals': '/jogos-gratis',
  mail: '/correio',
};

/** The path of the home screen, where the person picks an application. */
export const HOME_PATH = '/';

/**
 * The application a page belongs to, or null for the platform (home screen, profile, family,
 * settings and any path the registry does not know).
 */
export function appOfPath(pathname: string): string | null {
  const entry = MODULES.find((m) => pathname === m.path || pathname.startsWith(`${m.path}/`));
  return entry?.app ?? null;
}

/** Whether an application is active, as far as the interface knows. Presentation only. */
export function isAppActive(app: string, activeApps: readonly string[] | undefined): boolean {
  return activeApps === undefined || activeApps.includes(app);
}

/** Os módulos que esta pessoa pode ver no menu, pela ordem do registo. */
/** The entries a person may choose to hide: their visible menu, minus the always-visible ones and the installation's. */
export function menuChoices(viewer: Pick<NavViewer, 'readOnly' | 'activeApps'>): ModuleEntry[] {
  return visibleModules({ readOnly: viewer.readOnly, instanceAdmin: false, activeApps: viewer.activeApps }).filter(
    (m) => !m.alwaysVisible && !m.instanceAdminOnly,
  );
}

export function visibleModules(viewer: NavViewer, modules: readonly ModuleEntry[] = MODULES): ModuleEntry[] {
  return modules.filter((m) => {
    if (m.instanceAdminOnly && !viewer.instanceAdmin) return false;
    if (m.access === 'write' && viewer.readOnly) return false;
    if (m.app !== undefined && !isAppActive(m.app, viewer.activeApps)) return false;
    if (viewer.scope !== undefined && (m.app ?? null) !== viewer.scope) return false;
    if (!m.alwaysVisible && viewer.hiddenModules?.includes(m.id)) return false;
    return true;
  });
}

/**
 * Path the app should open at login when the person chose a start page, or null to keep
 * the dashboard. A start page only applies while its module is visible to the person, so
 * a module hidden in the profile is never opened by surprise. Presentation only: access is
 * still decided by the server.
 */
export function startPathFor(startPage: string | null, viewer: NavViewer): string | null {
  if (!startPage || startPage === HOME_PATH) return null;
  const entry = MODULES.find((m) => m.path === startPage);
  if (!entry) return null;
  return visibleModules(viewer).some((m) => m.id === entry.id) ? entry.path : null;
}
