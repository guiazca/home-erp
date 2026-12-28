import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { START_PAGE_LABELS } from '../pages/ProfilePage';
import { MODULES } from './navigation';

// Guards the navigation consistency: every entry the menu can show, and every page a
// person may choose as their first screen, must have a route. Otherwise a link leads
// to the catch-all redirect, or a start page silently falls back to the Dashboard.
const here = dirname(fileURLToPath(import.meta.url));
const appSource = readFileSync(join(here, '..', '..', 'App.tsx'), 'utf8');
const routedPaths = new Set([...appSource.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]));

describe('navigation consistency: the menu and start pages reach a real route', () => {
  it('finds the application routes in App.tsx', () => {
    expect(routedPaths.has('/')).toBe(true);
    expect(routedPaths.has('/perfil')).toBe(true);
  });

  it('gives every menu module a route, so no menu link lands on the catch-all redirect', () => {
    const missing = MODULES.map((m) => m.path).filter((path) => !routedPaths.has(path));
    expect(missing).toEqual([]);
  });

  it('gives every page offered as a start page a route', () => {
    const missing = Object.keys(START_PAGE_LABELS).filter((path) => !routedPaths.has(path));
    expect(missing).toEqual([]);
  });

  it('keeps the module ids unique, because the hidden-modules preference refers to them', () => {
    const ids = MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
