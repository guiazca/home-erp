/**
 * The first screen of each application that has screens, by application key.
 * Without imports: the build also reads it, to write one installable app per module.
 */
export const APP_HOMES: Readonly<Record<string, string>> = {
  finance: '/financeiro',
  'price-tracking': '/acompanhamento-precos',
  'game-deals': '/jogos-gratis',
  'family-tasks': '/tarefas',
  mail: '/correio',
  'video-downloads': '/videos',
};

/**
 * Single screens of an application that also install as an app of their own, by their id in the
 * menu registry. They follow their application: when it is off, so are they.
 */
export const SCREEN_APPS: Readonly<Record<string, { app: string; home: string }>> = {
  warranties: { app: 'finance', home: '/garantias' },
};

/** The first screen of everything a phone can install besides the whole app. */
export const INSTALLABLE_HOMES: Readonly<Record<string, string>> = {
  ...APP_HOMES,
  ...Object.fromEntries(Object.entries(SCREEN_APPS).map(([id, { home }]) => [id, home])),
};

/**
 * Address of the installed whole app. Not `/`: a phone treats every address inside an installed
 * app as that app, so with `/` it would refuse to install a module after the whole app.
 */
export const FULL_APP_ROOT = '/app/home-erp/';

/** Address of an installed module: a folder of its own, that no other installed app contains. */
export function moduleAppRoot(app: string): string {
  return `/app${INSTALLABLE_HOMES[app]}/`;
}
