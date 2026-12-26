import { describe, expect, it } from 'vitest';
import { START_PAGE_KEYS } from '../pages/ProfilePage';
import { MODULES } from './navigation';

// The first screens a person may choose are kept by hand in two places: the profile's
// option list (this app) and the server's START_PAGE_REGISTRY. This guard keeps the
// web side honest against the menu registry: every choice must be a menu module, and a
// write-only page must stay write-only, so a choice never offers a page the menu hides.
describe('start page choices agree with the module registry', () => {
  const modulesByPath = new Map(MODULES.map((m) => [m.path, m]));

  it('offers only paths that exist in the module registry', () => {
    const unknown = Object.keys(START_PAGE_KEYS).filter((path) => !modulesByPath.has(path));
    expect(unknown).toEqual([]);
  });

  it('keeps the write-only access rule identical for every choice', () => {
    const writeOnlyInMenu = MODULES.filter((m) => m.access === 'write').map((m) => m.path);
    const writeOnlyChoices = Object.keys(START_PAGE_KEYS).filter((path) => modulesByPath.get(path)?.access === 'write');
    expect(writeOnlyChoices.sort()).toEqual(writeOnlyInMenu.filter((path) => path in START_PAGE_KEYS).sort());
  });

  it('never offers an installation-admin module as a start page', () => {
    const adminChoices = Object.keys(START_PAGE_KEYS).filter((path) => modulesByPath.get(path)?.instanceAdminOnly);
    expect(adminChoices).toEqual([]);
  });
});
