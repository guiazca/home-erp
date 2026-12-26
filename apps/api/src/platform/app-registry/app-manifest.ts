/**
 * What an application declares about itself (ADR-0052, ADR-0059). The manifest is code that
 * ships with the release: nothing here is read from outside the repository.
 */
export interface AppManifest {
  /** Stable kebab-case key. It is also the first segment of every route of the application. */
  readonly key: string;
  /** Keys of the applications this one needs active. */
  readonly dependsOn: readonly string[];
}

/** Injection token for the manifests of every application wired into this release. */
export const APP_MANIFESTS = Symbol('APP_MANIFESTS');

export const APP_KEY_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const APP_KEY_MAX_LENGTH = 40;

/** Everything wrong with a set of manifests; empty when the set is valid. */
export function manifestProblems(manifests: readonly AppManifest[]): string[] {
  const problems: string[] = [];
  const byKey = new Map<string, AppManifest>();
  for (const manifest of manifests) {
    if (manifest.key.length > APP_KEY_MAX_LENGTH || !APP_KEY_PATTERN.test(manifest.key)) {
      problems.push(`invalid key: ${JSON.stringify(manifest.key)}`);
    } else if (byKey.has(manifest.key)) {
      problems.push(`duplicate key: ${manifest.key}`);
    } else {
      byKey.set(manifest.key, manifest);
    }
  }
  for (const manifest of byKey.values()) {
    for (const dependency of manifest.dependsOn) {
      if (!byKey.has(dependency)) problems.push(`${manifest.key} depends on unknown application: ${dependency}`);
    }
  }
  const cycle = firstCycle(byKey);
  if (cycle) problems.push(`dependency cycle: ${cycle.join(' -> ')}`);
  return problems;
}

/** The first dependency cycle found, as the path that closes it, in manifest order. */
function firstCycle(byKey: ReadonlyMap<string, AppManifest>): string[] | null {
  const done = new Set<string>();
  const visit = (key: string, path: string[]): string[] | null => {
    const at = path.indexOf(key);
    if (at !== -1) return [...path.slice(at), key];
    if (done.has(key)) return null;
    for (const dependency of byKey.get(key)?.dependsOn ?? []) {
      if (!byKey.has(dependency)) continue;
      const cycle = visit(dependency, [...path, key]);
      if (cycle) return cycle;
    }
    done.add(key);
    return null;
  };
  for (const key of byKey.keys()) {
    const cycle = visit(key, []);
    if (cycle) return cycle;
  }
  return null;
}
