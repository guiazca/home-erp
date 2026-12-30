import { isInstalled } from '../../lib/install-prompt';
import { APP_HOMES, FULL_APP_ROOT, moduleAppRoot } from './app-homes';
import { appOfPath, isAppActive } from './navigation';

/**
 * The same page serves the browser (`/`), the installed whole app and one installed app per
 * module. Which one it is comes only from the address it was loaded from.
 */
const MODULE_BY_ROOT = new Map(Object.keys(APP_HOMES).map((app) => [moduleAppRoot(app), app]));
const STORED_ROOT = 'home-erp:web-app-root';

/** Where the current app starts: `/` in the browser, or the folder of an installable app. */
export function webAppRoot(pathname = window.location.pathname): string {
  return [FULL_APP_ROOT, ...MODULE_BY_ROOT.keys()].find((root) => pathname.startsWith(root)) ?? '/';
}

/** The only module this app shows, or null when it shows all of them. */
export function onlyModule(pathname = window.location.pathname): string | null {
  return MODULE_BY_ROOT.get(webAppRoot(pathname)) ?? null;
}

/** What can be installed, by the address of its installation page: the whole app and each active module. */
export function installChoices(activeApps: readonly string[] | undefined): { module: string | null; href: string }[] {
  const modules = Object.keys(APP_HOMES).filter((app) => isAppActive(app, activeApps));
  return [
    { module: null, href: `${FULL_APP_ROOT}instalar` },
    ...modules.map((module) => ({ module, href: `${moduleAppRoot(module)}instalar` })),
  ];
}

/**
 * The way back into the installed app, or null to stay. An external sign-in (Gmail) returns to
 * the address of the browser, outside the installed app; the window remembers where it came from.
 */
export function installedAppReturn({ pathname, search, hash } = window.location): string | null {
  try {
    const root = webAppRoot(pathname);
    if (root !== '/') {
      if (isInstalled()) sessionStorage.setItem(STORED_ROOT, root);
      return null;
    }
    const stored = sessionStorage.getItem(STORED_ROOT);
    // `/` is how a person leaves on purpose; a module never takes in the page of another one.
    if (!stored || pathname === '/' || webAppRoot(stored) !== stored) return null;
    const only = onlyModule(stored);
    if (only && appOfPath(pathname) !== only) return null;
    return `${stored}${pathname.slice(1)}${search}${hash}`;
  } catch {
    // Storage refused by the browser: the page still opens, at the address it was asked for.
    return null;
  }
}
