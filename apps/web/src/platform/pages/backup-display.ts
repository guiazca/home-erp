import { ApiError, type BackupJobStatus, type BackupSet } from '../../lib/api';

/** Classe de cor de cada estado de operação; o texto vem de `backup:jobStatus.*`. */
export const JOB_STATUS_BADGE: Record<BackupJobStatus, string> = {
  running: 'badge--info',
  succeeded: 'badge--positive',
  failed: 'badge--negative',
  interrupted: 'badge--warning',
  skipped: 'badge--neutral',
  needs_attention: 'badge--negative',
};

/** Chaves de `backup:weekdays.*`, pela ordem de `Date.getDay()`. */
export const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

/** Tamanho de ficheiro com o separador decimal do agregado (`locale`). Não é montante. */
export function formatBytes(n: number | null, locale = 'pt-PT'): string {
  if (n === null || n === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${new Intl.NumberFormat(locale, { minimumFractionDigits: i === 0 ? 0 : 1, maximumFractionDigits: i === 0 ? 0 : 1 }).format(v)} ${units[i]}`;
}

export function formatDateTime(iso: string | null, locale: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

export const pad = (n: number) => String(n).padStart(2, '0');

/** Expressão oficial de semver.org (2.0.0), igual à do serviço de backup. */
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/**
 * Confirmações que o restauro deste backup exige e mostra. Única fonte para o ecrã e para o envio,
 * para que nunca se envie uma confirmação que a caixa não mostra, nem se omita uma que é pedida.
 * Versões que não são SemVer não se comparam: exigem reconhecimento explícito (BKP-017).
 */
export function acksShownFor(set: Pick<BackupSet, 'legacy' | 'appVersion'> | undefined, installed: string) {
  if (!set) return { legacy: false, newer: false, unverified: false };
  if (set.legacy) return { legacy: true, newer: false, unverified: false };
  const comparable = SEMVER_RE.test(set.appVersion ?? '') && SEMVER_RE.test(installed);
  return { legacy: false, newer: comparable && set.appVersion !== installed, unverified: !comparable };
}

/**
 * The message shown for a failed request: the problem's detail, else its title.
 * `unexpected` is the catalog text for an error that is not an API problem.
 */
export const problem = (e: unknown, unexpected: string) =>
  e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : e ? unexpected : null;
