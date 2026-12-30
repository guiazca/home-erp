import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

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

  it('opens the whole app from the root of its own address', () => {
    // Relative to the installation: no host is ever written in the manifest.
    expect([manifest.id, manifest.start_url, manifest.scope]).toEqual(['/', '/', '/']);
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
