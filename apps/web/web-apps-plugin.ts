import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { INSTALLABLE_HOMES, moduleAppRoot } from './src/platform/modules/app-homes.ts';

/**
 * One installable app per module: each has its own page and manifest under `/app/<module>/`,
 * written by the build from the page and the manifest of the whole app. The phone reads them
 * before any script runs, so they cannot be decided in the browser.
 */
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown>;

/** Name under the icon of a phone, which cuts longer ones at about 12 characters. */
export const SHORT_NAMES: Readonly<Record<string, string>> = {
  finance: 'Financeiro',
  'price-tracking': 'Preços',
  'game-deals': 'Jogos grátis',
  'family-tasks': 'Tarefas',
  mail: 'E-mails',
  'video-downloads': 'Vídeos',
  warranties: 'Garantias',
};

const catalog = () =>
  read('../../packages/i18n/locales/pt-PT/apps.json') as { names: Record<string, string>; descriptions: Record<string, string> };

export function moduleManifest(app: string): Record<string, unknown> {
  const root = moduleAppRoot(app);
  const { names, descriptions } = catalog();
  const icon = (file: string, size: number, purpose?: string) => ({
    src: `/brand/apps/${app}/${file}-${size}.png`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    ...(purpose && { purpose }),
  });
  return {
    ...read('./public/manifest.webmanifest'),
    id: root,
    start_url: root,
    scope: root,
    name: `${names[app]} · Home ERP`,
    short_name: SHORT_NAMES[app],
    description: descriptions[app],
    icons: [icon('icon', 192), icon('icon', 512), icon('icon-maskable', 192, 'maskable'), icon('icon-maskable', 512, 'maskable')],
  };
}

/** The page of the whole app, naming the module where the phone looks. */
export function moduleHtml(html: string, app: string): string {
  const replace = (from: string, to: string) => {
    if (!html.includes(from)) throw new Error(`index.html no longer has: ${from}`);
    html = html.replace(from, to);
  };
  replace('href="/manifest.webmanifest"', `href="${moduleAppRoot(app)}manifest.webmanifest"`);
  replace('href="/brand/apple-touch-icon.png"', `href="/brand/apps/${app}/apple-touch-icon.png"`);
  replace('<title>Home ERP</title>', `<title>${SHORT_NAMES[app]}</title>`);
  return html;
}

export function webAppsPlugin(): Plugin {
  const apps = Object.keys(INSTALLABLE_HOMES);
  return {
    name: 'home-erp-web-apps',
    // Development: the server answers these addresses with index.html, as nginx does in production.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const app = apps.find((key) => req.url === `${moduleAppRoot(key)}manifest.webmanifest`);
        if (!app) return next();
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(JSON.stringify(moduleManifest(app)));
      });
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { originalUrl }) {
        const app = apps.find((key) => originalUrl?.startsWith(moduleAppRoot(key)));
        return app ? moduleHtml(html, app) : html;
      },
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') throw new Error('The build has no index.html.');
        for (const app of apps) {
          const folder = moduleAppRoot(app).slice(1);
          this.emitFile({ type: 'asset', fileName: `${folder}index.html`, source: moduleHtml(String(index.source), app) });
          this.emitFile({ type: 'asset', fileName: `${folder}manifest.webmanifest`, source: JSON.stringify(moduleManifest(app), null, 2) });
        }
      },
    },
  };
}
