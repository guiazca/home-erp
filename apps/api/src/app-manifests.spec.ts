import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_MANIFESTS_OF_THIS_RELEASE } from './app-manifests';
import { manifestProblems } from './platform/app-registry/app-manifest';

/**
 * The activation guard decides by the first segment of the route (ADR-0059). These tests keep
 * the three things it relies on in agreement: the manifests, the routes and the wiring.
 */
const SRC = __dirname;
const MODULES = join(SRC, 'modules');
const KEYS = APP_MANIFESTS_OF_THIS_RELEASE.map((m) => m.key);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

const HTTP_METHOD = /@(?:Get|Post|Put|Patch|Delete|Head|Options|All)\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/g;
const CONTROLLER = /@Controller\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/;

/** Every route a controller file declares, as `prefix/path` without the global prefix. */
function routesOf(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const controller = CONTROLLER.exec(source);
  if (!controller) return [];
  const prefix = controller[1] ?? controller[2] ?? '';
  return [...source.matchAll(HTTP_METHOD)].map((m) => [prefix, m[1] ?? m[2] ?? ''].filter(Boolean).join('/'));
}

const firstSegment = (route: string) => route.split('/')[0] ?? '';

describe('application manifests of this release', () => {
  it('are valid together: keys, dependencies and no cycles', () => {
    expect(manifestProblems(APP_MANIFESTS_OF_THIS_RELEASE)).toEqual([]);
  });

  it('each application folder that has routes has a manifest with the folder name as its key', () => {
    const withRoutes = readdirSync(MODULES).filter((name) => sourceFiles(join(MODULES, name)).some((file) => routesOf(file).length > 0));
    expect(withRoutes.sort()).toEqual([...KEYS].sort());
  });

  it('every route of an application starts with its key, so the guard can tell whose it is', () => {
    const strays: string[] = [];
    for (const key of KEYS) {
      for (const file of sourceFiles(join(MODULES, key))) {
        for (const route of routesOf(file)) {
          if (firstSegment(route) !== key) strays.push(`${relative(SRC, file).split(sep).join('/')}: ${route}`);
        }
      }
    }
    expect(strays).toEqual([]);
  });

  it('platform routes under an application key are only the known ones, and they close with that application', () => {
    // The platform attaches files to Finance contracts and bills under Finance paths. That is
    // the open question about attachments in ADR-0052; while it stands, these routes are refused
    // when Finance is off, which is what a route about a Finance record should do. The list may
    // only shrink: a new platform route under an application key fails here.
    const KNOWN = [
      'platform/attachments/attachments.controller.ts: finance/bills/:id/attachments',
      'platform/attachments/attachments.controller.ts: finance/contracts/:id/attachments',
    ];
    const shadowed: string[] = [];
    for (const file of sourceFiles(join(SRC, 'platform'))) {
      for (const route of routesOf(file)) {
        if (KEYS.includes(firstSegment(route))) shadowed.push(`${relative(SRC, file).split(sep).join('/')}: ${route}`);
      }
    }
    expect(shadowed.sort()).toEqual(KNOWN);
  });

  it('finds routes at all: a broken scan must not pass by finding nothing', () => {
    const finance = sourceFiles(join(MODULES, 'finance')).flatMap(routesOf);
    expect(finance.length).toBeGreaterThan(50);
    expect(finance).toContain('finance/refunds/links');
  });
});
