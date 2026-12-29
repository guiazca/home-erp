import { describe, expect, it } from 'vitest';
import modulesJson from '@home-erp/module-registry/modules.json';
import { APP_HOMES, MODULES, NAV_GROUP_ORDER } from './navigation';

// modules.json is plain data: nothing checks it at compile time, so a misspelled key
// (for example `instanceAdmin`) would be ignored silently and a rule would stop applying.
// These tests reject unknown keys, wrong types and applications without a home.
const KNOWN_KEYS = new Set(['id', 'group', 'path', 'labelKey', 'access', 'app', 'instanceAdminOnly', 'alwaysVisible']);
const raw = modulesJson as Array<Record<string, unknown>>;

describe('modules.json shape', () => {
  it('uses only the keys the menu understands', () => {
    for (const entry of raw) {
      const unknown = Object.keys(entry).filter((key) => !KNOWN_KEYS.has(key));
      expect(unknown, `unknown keys in module ${String(entry.id)}`).toEqual([]);
    }
  });

  it('types every key: strings, a known access level, and booleans for the flags', () => {
    for (const entry of raw) {
      for (const key of ['id', 'group', 'path', 'labelKey', 'access']) {
        expect(typeof entry[key], `${key} of ${String(entry.id)}`).toBe('string');
      }
      expect(['read', 'write']).toContain(entry.access);
      for (const flag of ['instanceAdminOnly', 'alwaysVisible']) {
        if (entry[flag] !== undefined) {
          expect(typeof entry[flag], `${flag} of ${String(entry.id)}`).toBe('boolean');
        }
      }
    }
  });

  it('has no duplicate paths, so one route belongs to one menu entry', () => {
    const paths = raw.map((entry) => entry.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('uses only navigation groups that have a place in the order', () => {
    for (const entry of MODULES) expect(NAV_GROUP_ORDER).toContain(entry.group);
  });

  it('gives every application used by a module a home screen', () => {
    const apps = new Set(MODULES.map((m) => m.app).filter((app): app is string => app !== undefined));
    for (const app of apps) {
      expect(Object.keys(APP_HOMES), `application ${app}`).toContain(app);
    }
  });
});
