import modulesJson from '@home-erp/module-registry/modules.json';
import { SCREEN_APPS } from './app-homes';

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

/**
 * The menu registry, data in `@home-erp/module-registry/modules.json`. Only the interface reads it;
 * the server decides start pages from `start-pages.json`. Changing a module is a data change there.
 */
export const MODULES: readonly ModuleEntry[] = modulesJson as readonly ModuleEntry[];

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
   * the id of a screen that installs on its own only that screen, `null` only the platform. Absent: everything the person may see.
   */
  scope?: string | null;
}

export { APP_HOMES } from './app-homes';

/** The path of the home screen, where the person picks an application. */
export const HOME_PATH = '/';

/**
 * The application a page belongs to, or null for the platform (home screen, profile, family,
 * settings and any path the registry does not know).
 */
export function appOfPath(pathname: string): string | null {
  return entryOfPath(pathname)?.app ?? null;
}

const entryOfPath = (pathname: string) => MODULES.find((m) => pathname === m.path || pathname.startsWith(`${m.path}/`));

const isInScope = (entry: ModuleEntry, scope: string | null) =>
  scope !== null && scope in SCREEN_APPS ? entry.id === scope : (entry.app ?? null) === scope;

/** Whether a page belongs to an application, or to a single screen that installs on its own. */
export function isPathInScope(pathname: string, scope: string): boolean {
  const entry = entryOfPath(pathname);
  return entry !== undefined && isInScope(entry, scope);
}

/** Whether an application is active, as far as the interface knows. Presentation only. */
export function isAppActive(app: string, activeApps: readonly string[] | undefined): boolean {
  return activeApps === undefined || activeApps.includes(app);
}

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
    if (viewer.scope !== undefined && !isInScope(m, viewer.scope)) return false;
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
