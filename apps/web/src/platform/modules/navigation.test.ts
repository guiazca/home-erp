import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, resources } from '@home-erp/i18n';
import { MODULES, NAV_GROUP_ORDER, isAppActive, menuChoices, startPathFor, visibleModules, type ModuleEntry } from './navigation';

const paths = (list: readonly ModuleEntry[]) => list.map((m) => m.path);

describe('module registry', () => {
  it('lists every module once, with a path and a label key', () => {
    const ids = MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MODULES) {
      expect(m.path.startsWith('/')).toBe(true);
      expect(m.labelKey.startsWith('nav.links.')).toBe(true);
      expect(NAV_GROUP_ORDER).toContain(m.group);
    }
  });

  it('gives every group a place in the navigation order, and no module a group that has no place', () => {
    // The order is the one the menu renders in; a module in a group missing from it would never be shown (WEB-12-12).
    expect(new Set(NAV_GROUP_ORDER).size).toBe(NAV_GROUP_ORDER.length);
    for (const m of MODULES) expect(NAV_GROUP_ORDER).toContain(m.group);
  });
});

describe('visibleModules', () => {
  const viewer = { readOnly: false, instanceAdmin: false };

  it('hides the settings page from everyone who is not the instance administrator', () => {
    expect(paths(visibleModules(viewer))).not.toContain('/configuracoes');
    expect(paths(visibleModules({ ...viewer, instanceAdmin: true }))).toContain('/configuracoes');
  });

  it('shows the writing modules to a viewer who may write', () => {
    expect(paths(visibleModules(viewer))).toContain('/importar');
  });

  it('hides write-only modules from a read-only viewer and keeps the read ones', () => {
    const visible = paths(visibleModules({ readOnly: true, instanceAdmin: false }));
    expect(visible).not.toContain('/importar');
    expect(visible).toContain('/transacoes');
    expect(visible).toContain('/perfil');
  });

  it('never grants a module a viewer does not already see: filtering only removes entries', () => {
    const all = paths(MODULES);
    const admin = paths(visibleModules({ readOnly: true, instanceAdmin: true }));
    for (const path of admin) expect(all).toContain(path);
  });

  it('keeps the relative order of the registry', () => {
    const visible = visibleModules(viewer);
    const indexes = visible.map((m) => MODULES.indexOf(m));
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it('removes the modules the person hid from their own menu', () => {
    const visible = paths(visibleModules({ ...viewer, hiddenModules: ['rates', 'cards'] }));
    expect(visible).not.toContain('/cambio');
    expect(visible).not.toContain('/cartoes');
    expect(visible).toContain('/transacoes');
  });

  it('never hides the profile page, so the person can always undo their choices', () => {
    const visible = paths(visibleModules({ ...viewer, hiddenModules: ['profile'] }));
    expect(visible).toContain('/perfil');
  });

  it('ignores hidden ids it does not know, so a stale preference cannot break the menu', () => {
    expect(paths(visibleModules({ ...viewer, hiddenModules: ['removed-module'] }))).toEqual(paths(visibleModules(viewer)));
  });
});

describe('menuChoices', () => {
  it('offers to hide every menu entry except the profile page and the installation settings', () => {
    const ids = menuChoices({ readOnly: false }).map((m) => m.id);
    expect(ids).toContain('transactions');
    expect(ids).not.toContain('profile');
    expect(ids).not.toContain('settings');
  });

  it('does not offer modules a read-only person cannot see', () => {
    expect(paths(menuChoices({ readOnly: true }))).not.toContain('/importar');
  });
});

describe('start page preference', () => {
  const open = { readOnly: false, instanceAdmin: false };

  it('uses the preferred page when the person can see its module', () => {
    expect(startPathFor('/contas', open)).toBe('/contas');
  });

  it('falls back to the dashboard (null) when the page module is hidden by the person', () => {
    expect(startPathFor('/contas', { ...open, hiddenModules: ['accounts'] })).toBeNull();
  });

  it('falls back when the page is write-only and the viewer is read-only', () => {
    expect(startPathFor('/importar', { ...open, readOnly: true })).toBeNull();
  });

  it('ignores the dashboard and unknown paths', () => {
    expect(startPathFor('/', open)).toBeNull();
    expect(startPathFor('/nao-existe', open)).toBeNull();
    expect(startPathFor(null, open)).toBeNull();
  });
});

describe('navigation catalog keys', () => {
  // The menu shows the key itself when the catalog lacks it, so every key the registry names must exist.
  const shell = (
    resources[DEFAULT_LOCALE] as unknown as { shell: { nav: { links: Record<string, string>; groups: Record<string, string> } } }
  ).shell;

  it('every module label is in the shell catalog', () => {
    for (const m of MODULES) {
      const key = m.labelKey.replace(/^nav\.links\./, '');
      expect(shell.nav.links[key], m.labelKey).toBeTruthy();
    }
  });

  it('every group title is in the shell catalog', () => {
    for (const group of NAV_GROUP_ORDER) {
      expect(shell.nav.groups[group], `nav.groups.${group}`).toBeTruthy();
    }
  });
});

describe('applications: a module belongs to the platform or to one application (ADR-0059)', () => {
  const viewer = { readOnly: false, instanceAdmin: true };

  it('only the family, the profile, the settings and the applications screen belong to the platform', () => {
    expect(MODULES.filter((m) => m.app === undefined).map((m) => m.id)).toEqual(['family', 'profile', 'settings', 'apps']);
    expect(new Set(MODULES.map((m) => m.app).filter(Boolean))).toEqual(new Set(['finance']));
  });

  it('removes every module of an application that is not active, and keeps the platform ones', () => {
    const visible = visibleModules({ ...viewer, activeApps: ['mail'] });
    expect(visible.map((m) => m.id)).toEqual(['family', 'profile', 'settings', 'apps']);
  });

  it('shows the modules of an active application', () => {
    const visible = paths(visibleModules({ ...viewer, activeApps: ['finance'] }));
    expect(visible).toContain('/transacoes');
    expect(visible).toContain('/perfil');
  });

  it('before the list of applications is known, nothing is hidden: the server still refuses', () => {
    expect(visibleModules(viewer)).toEqual(visibleModules({ ...viewer, activeApps: ['finance'] }));
  });

  it('offers the applications screen only to the instance administrator', () => {
    expect(paths(visibleModules({ readOnly: false, instanceAdmin: false }))).not.toContain('/modulos');
    expect(paths(visibleModules(viewer))).toContain('/modulos');
  });

  it('does not offer, as a menu choice, a module of an application that is not active', () => {
    expect(menuChoices({ readOnly: false, activeApps: [] })).toEqual([{ ...MODULES.find((m) => m.id === 'family')! }]);
    expect(menuChoices({ readOnly: false, activeApps: ['finance'] }).map((m) => m.id)).toContain('transactions');
  });

  it('does not open a preferred start page whose application was switched off', () => {
    expect(startPathFor('/transacoes', { ...viewer, activeApps: [] })).toBeNull();
    expect(startPathFor('/transacoes', { ...viewer, activeApps: ['finance'] })).toBe('/transacoes');
  });

  it('isAppActive: unknown list counts as active, a known list decides', () => {
    expect(isAppActive('finance', undefined)).toBe(true);
    expect(isAppActive('finance', ['finance'])).toBe(true);
    expect(isAppActive('finance', ['mail'])).toBe(false);
  });
});
