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
 * Address of the installed whole app. Not `/`: a phone treats every address inside an installed
 * app as that app, so with `/` it would refuse to install a module after the whole app.
 */
export const FULL_APP_ROOT = '/app/home-erp/';

/** Address of an installed module: a folder of its own, that no other installed app contains. */
export function moduleAppRoot(app: string): string {
  return `/app${APP_HOMES[app]}/`;
}
