// Draws the icons of the installable module apps (public/brand/apps/<module>/) from AppSymbol.
// Run it after adding a module or changing a symbol: node scripts/build-app-icons.mjs
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const WEB = join(import.meta.dirname, '..');
const vite = await createServer({ root: WEB, server: { middlewareMode: true }, appType: 'custom', logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const { INSTALLABLE_HOMES } = await vite.ssrLoadModule('/src/platform/modules/app-homes.ts');
  const { AppSymbol } = await vite.ssrLoadModule('/src/platform/pages/AppSymbol.tsx');
  const require = createRequire(import.meta.url);
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');

  // Same navy and corner as hg-app-icon.svg. A maskable icon keeps the drawing inside the
  // central circle that no phone cuts, and is opaque to the edge.
  const KINDS = [
    { file: 'icon-192', size: 192, symbol: 0.62, radius: 0.21875 },
    { file: 'icon-512', size: 512, symbol: 0.62, radius: 0.21875 },
    { file: 'icon-maskable-192', size: 192, symbol: 0.5, radius: 0 },
    { file: 'icon-maskable-512', size: 512, symbol: 0.5, radius: 0 },
    { file: 'apple-touch-icon', size: 180, symbol: 0.58, radius: 0 },
  ];
  for (const app of Object.keys(INSTALLABLE_HOMES)) {
    const folder = join(WEB, 'public/brand/apps', app);
    mkdirSync(folder, { recursive: true });
    const symbol = renderToStaticMarkup(createElement(AppSymbol, { app }));
    for (const { file, size, symbol: share, radius } of KINDS) {
      const page = await browser.newPage({ viewport: { width: size, height: size } });
      await page.setContent(`<style>
        body { margin: 0; }
        div { width: ${size}px; height: ${size}px; border-radius: ${size * radius}px; background: #121C30; color: #16B8A6; display: grid; place-items: center; }
        svg { width: ${size * share}px; height: ${size * share}px; }
      </style><div>${symbol}</div>`);
      await page.screenshot({ path: join(folder, `${file}.png`), omitBackground: radius > 0 });
      await page.close();
    }
  }
} finally {
  await browser.close();
  await vite.close();
}
