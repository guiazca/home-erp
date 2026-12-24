import { describe, expect, it } from 'vitest';
import { MODULES, NAV_GROUP_ORDER, visibleModules, type ModuleEntry } from './navigation';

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

  it('keeps the navigation order: each group in the order its modules were registered', () => {
    const groups = NAV_GROUP_ORDER.filter((g) => MODULES.some((m) => m.group === g));
    expect(groups).toEqual(['today', 'money', 'commitments', 'analysis', 'home']);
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
});
