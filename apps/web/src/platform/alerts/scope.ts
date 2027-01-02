import type { AlertView } from './api';

/** Keeps the alerts whose link is in the scope the app shell gives (one module), or all of them when `inScope` is null. */
export function alertsInScope(alerts: AlertView[], inScope: ((link: string) => boolean) | null): AlertView[] {
  return inScope === null ? alerts : alerts.filter((a) => inScope(a.link));
}
