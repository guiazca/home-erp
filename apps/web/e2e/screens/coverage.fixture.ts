import { test as base } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { convert } from 'ast-v8-to-istanbul';
import { parseAstAsync } from 'vite';

// Screen tests with line coverage of the app's own source. Every test records the V8 coverage of the
// modules under src/ that the page loaded, converts it with the source maps Vite inlines, and writes one
// raw file under coverage-e2e/raw. e2e/coverage-report.mjs merges them into a per-screen summary.
// Only Chromium reports JS coverage; the suite runs on it.

const RAW_DIR = fileURLToPath(new URL('../../coverage-e2e/raw/', import.meta.url));
const APP_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** The inline source map Vite appends to each served module, or undefined. */
function inlineSourceMap(code: string): unknown {
  const match = code.match(/sourceMappingURL=data:application\/json;(?:charset=[\w-]+;)?base64,([A-Za-z0-9+/=]+)/);
  return match ? JSON.parse(Buffer.from(match[1]!, 'base64').toString('utf8')) : undefined;
}

export const test = base.extend<{ recordCoverage: void }>({
  recordCoverage: [
    async ({ page }, use) => {
      // resetOnNavigation: false keeps the coverage of every page the test visits.
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      await use();
      let entries: Awaited<ReturnType<typeof page.coverage.stopJSCoverage>> = [];
      try {
        entries = await page.coverage.stopJSCoverage();
      } catch {
        // The page was closed by the test: nothing to record for it.
        return;
      }
      mkdirSync(RAW_DIR, { recursive: true });
      const merged: Record<string, unknown> = {};
      for (const entry of entries) {
        const path = new URL(entry.url).pathname;
        if (!path.startsWith('/src/') || path.includes('/node_modules/')) continue;
        if (!entry.source) continue;
        try {
          const ast = await parseAstAsync(entry.source);
          // The converter needs a file URL: the module's path under apps/web, where its source maps point.
          const fileUrl = pathToFileURL(`${APP_ROOT}${path.slice(1)}`).href;
          const data = await convert({
            ast,
            code: entry.source,
            wrapperLength: 0,
            coverage: { url: fileUrl, functions: entry.functions },
            sourceMap: inlineSourceMap(entry.source) as never,
          });
          Object.assign(merged, data);
        } catch (error) {
          // A module that cannot be converted leaves its coverage out; the screen test itself still counts.
          console.warn(`coverage: ${path} not recorded: ${(error as Error).message}`);
        }
      }
      if (Object.keys(merged).length > 0) {
        writeFileSync(`${RAW_DIR}${randomUUID()}.json`, JSON.stringify(merged));
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
