import type { AppManifest } from './app-manifest';

/**
 * - `available`: ships with the release, never installed on this instance.
 * - `active`: installed; its routes answer.
 * - `disabled`: installed and switched off; its data is kept.
 */
export type AppStatus = 'available' | 'active' | 'disabled';

export type AppProblem = 'APP_UNKNOWN' | 'APP_DEPENDENCY_NOT_ACTIVE' | 'APP_NOT_INSTALLED' | 'APP_REQUIRED_BY_ACTIVE';

export function statusOf(row: { active: boolean } | null | undefined): AppStatus {
  if (!row) return 'available';
  return row.active ? 'active' : 'disabled';
}

const status = (key: string, statuses: ReadonlyMap<string, AppStatus>): AppStatus => statuses.get(key) ?? 'available';

/** Why `key` cannot be installed (or switched back on) now, or null when it can. */
export function installProblem(
  key: string,
  manifests: readonly AppManifest[],
  statuses: ReadonlyMap<string, AppStatus>,
): AppProblem | null {
  const manifest = manifests.find((m) => m.key === key);
  if (!manifest) return 'APP_UNKNOWN';
  return manifest.dependsOn.every((dependency) => status(dependency, statuses) === 'active') ? null : 'APP_DEPENDENCY_NOT_ACTIVE';
}

/** Why `key` cannot be switched off now, or null when it can. */
export function deactivateProblem(
  key: string,
  manifests: readonly AppManifest[],
  statuses: ReadonlyMap<string, AppStatus>,
): AppProblem | null {
  if (!manifests.some((m) => m.key === key)) return 'APP_UNKNOWN';
  if (status(key, statuses) === 'available') return 'APP_NOT_INSTALLED';
  const needed = manifests.some((m) => m.dependsOn.includes(key) && status(m.key, statuses) === 'active');
  return needed ? 'APP_REQUIRED_BY_ACTIVE' : null;
}

const APP_ROUTE = /^\/api\/v1\/([^/]+)(?:\/|$)/;

/**
 * The application a request path belongs to, or null for platform routes. Every route of an
 * application starts with its key (ADR-0052). Express matches routes without regard to case,
 * so the comparison does the same.
 */
export function appKeyOfPath(path: string, keys: readonly string[]): string | null {
  const segment = APP_ROUTE.exec(path.toLowerCase())?.[1];
  return segment !== undefined && keys.includes(segment) ? segment : null;
}
