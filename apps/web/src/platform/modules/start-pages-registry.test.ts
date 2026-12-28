import { describe, expect, it } from 'vitest';
import startPageRegistry from '@home-erp/module-registry/start-pages.json';
import { START_PAGE_LABELS } from '../pages/ProfilePage';
import { HOME_PATH, MODULES } from './navigation';

// The first screens a person may choose come from one shared file, the module registry,
// read by the server and by this app. The profile labels each of them, and the menu must
// still show each one to the people allowed to choose it. These tests fail when the lists
// drift apart, so adding a page cannot leave one side behind.
type Access = 'read' | 'write';
const registry = startPageRegistry as ReadonlyArray<{ path: string; access: Access }>;

describe('start page choices come from the shared module registry', () => {
  const modulesByPath = new Map(MODULES.map((m) => [m.path, m]));
  const registryPaths = registry.map((p) => p.path).sort();

  it('has the home screen and no duplicate paths', () => {
    expect(registryPaths).toContain(HOME_PATH);
    expect(new Set(registryPaths).size).toBe(registryPaths.length);
  });

  it('labels every registry path and nothing else', () => {
    expect(Object.keys(START_PAGE_LABELS).sort()).toEqual(registryPaths);
  });

  it('offers only the home screen and paths that exist in the module menu', () => {
    const unknown = registryPaths.filter((path) => path !== HOME_PATH && !modulesByPath.has(path));
    expect(unknown).toEqual([]);
    expect(START_PAGE_LABELS[HOME_PATH]).toBe('startPage.home');
  });

  it('keeps the write-only rule identical between the registry and the menu', () => {
    const writeInRegistry = registry.filter((p) => p.access === 'write').map((p) => p.path);
    const writeInMenu = registryPaths.filter((path) => modulesByPath.get(path)?.access === 'write');
    expect(writeInRegistry.sort()).toEqual(writeInMenu.sort());
  });

  it('never offers an installation-admin module as a start page', () => {
    const adminChoices = registryPaths.filter((path) => modulesByPath.get(path)?.instanceAdminOnly);
    expect(adminChoices).toEqual([]);
  });
});
