import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { moduleHtml, moduleManifest } from '../web-apps-plugin';
import { APP_HOMES, INSTALLABLE_HOMES, FULL_APP_ROOT, moduleAppRoot } from './platform/modules/app-homes';
import { MODULES } from './platform/modules/navigation';

// What a phone reads to install the app: the manifest, its icons and the links in index.html.
// Criteria: https://web.dev/articles/install-criteria
const WEB = join(import.meta.dirname, '..');
const PUBLIC = join(WEB, 'public');

interface Manifest {
  id: string;
  name: string;
  short_name: string;
  lang: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  prefer_related_applications?: boolean;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}

const manifest = JSON.parse(readFileSync(join(PUBLIC, 'manifest.webmanifest'), 'utf8')) as Manifest;
const html = readFileSync(join(WEB, 'index.html'), 'utf8');

/** Width, height and colour type, straight from the PNG header. */
function png(src: string) {
  const file = readFileSync(join(PUBLIC, src));
  expect(file.subarray(1, 4).toString()).toBe('PNG');
  return { size: `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`, hasAlpha: file[25] === 4 || file[25] === 6 };
}

describe('installable web app', () => {
  it('has what a browser needs to offer the installation', () => {
    expect(manifest.name).toBe('Home ERP');
    // Longer names are cut under the icon of a phone.
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.lang).toBe('pt-PT');
    expect(manifest.display).toBe('standalone');
    expect(manifest.prefer_related_applications ?? false).toBe(false);
  });

  it('opens the whole app from its own folder', () => {
    // Relative to the installation: no host is ever written in the manifest.
    expect([manifest.id, manifest.start_url, manifest.scope]).toEqual(['/', FULL_APP_ROOT, FULL_APP_ROOT]);
  });

  it('declares icons that exist with the declared size, in 192 and 512 px, normal and maskable', () => {
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      expect(png(icon.src).size).toBe(icon.sizes);
    }
    const kinds = manifest.icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`).sort();
    expect(kinds).toEqual(['192x192 any', '192x192 maskable', '512x512 any', '512x512 maskable']);
  });

  it('uses opaque icons where the phone cuts the shape itself', () => {
    // A transparent corner shows up as black (iOS) or as a gap (Android).
    for (const icon of manifest.icons.filter((i) => i.purpose === 'maskable')) expect(png(icon.src).hasAlpha, icon.src).toBe(false);
    const apple = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(html)?.[1];
    expect(apple).toBeDefined();
    expect(png(apple!)).toEqual({ size: '180x180', hasAlpha: false });
  });

  it('is linked from the page, with the same colour in both places', () => {
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain(`<meta name="theme-color" content="${manifest.theme_color}" />`);
    expect(manifest.background_color).toBe(manifest.theme_color);
  });
});

describe('one installable app per module', () => {
  const apps = Object.keys(INSTALLABLE_HOMES);
  const manifests = apps.map((app) => moduleManifest(app) as unknown as Manifest);

  it('covers every module that has screens', () => {
    expect([...new Set(MODULES.flatMap((m) => m.app ?? []))].sort()).toEqual(Object.keys(APP_HOMES).sort());
  });

  it('never puts one installed app inside another: Android would not install the second', () => {
    const scopes = [manifest, ...manifests].map((m) => m.scope);
    for (const scope of scopes)
      expect(
        scopes.filter((other) => scope.startsWith(other)),
        scope,
      ).toEqual([scope]);
    expect(new Set([manifest, ...manifests].map((m) => m.id)).size).toBe(scopes.length);
  });

  it.each(apps)('%s has its own name, address and icons', (app) => {
    const own = moduleManifest(app) as unknown as Manifest;
    const root = moduleAppRoot(app);
    expect([own.id, own.start_url, own.scope]).toEqual([root, root, root]);
    expect(own.name).toMatch(/^.+ · Home ERP$/);
    expect(own.name).not.toContain('undefined');
    expect(own.short_name.length).toBeGreaterThan(0);
    expect(own.short_name.length).toBeLessThanOrEqual(12);
    expect([own.lang, own.display, own.theme_color]).toEqual([manifest.lang, manifest.display, manifest.theme_color]);
    expect(own.icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`).sort()).toEqual([
      '192x192 any',
      '192x192 maskable',
      '512x512 any',
      '512x512 maskable',
    ]);
    for (const icon of own.icons) {
      expect(png(icon.src).size).toBe(icon.sizes);
      if (icon.purpose === 'maskable') expect(png(icon.src).hasAlpha, icon.src).toBe(false);
    }
  });

  it.each(apps)('%s is what its page tells the phone to install', (app) => {
    const page = moduleHtml(html, app);
    expect(page).toContain(`<link rel="manifest" href="${moduleAppRoot(app)}manifest.webmanifest" />`);
    const apple = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(page)?.[1];
    expect(png(apple!)).toEqual({ size: '180x180', hasAlpha: false });
    expect(page).not.toContain('<title>Home ERP</title>');
  });
});
