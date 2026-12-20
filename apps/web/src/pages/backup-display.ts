import { ApiError, type BackupJob, type BackupJobStatus, type BackupSet } from '../lib/api';

export const JOB_KIND: Record<BackupJob['kind'], string> = {
  backup: 'Backup',
  verify: 'Verificação',
  rehearse: 'Ensaio de restauro',
  restore: 'Restauro',
};

export const JOB_STATUS: Record<BackupJobStatus, { label: string; badge: string }> = {
  running: { label: 'Em curso', badge: 'badge--info' },
  succeeded: { label: 'Concluído', badge: 'badge--positive' },
  failed: { label: 'Falhou', badge: 'badge--negative' },
  interrupted: { label: 'Interrompido', badge: 'badge--warning' },
  skipped: { label: 'Ignorado', badge: 'badge--neutral' },
  needs_attention: { label: 'Requer atenção', badge: 'badge--negative' },
};

export const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

export function formatBytes(n: number | null): string {
  if (n === null || n === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1).replace('.', ',')} ${units[i]}`;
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

/** The message shown for a failed request: the problem's detail, else its title. */
export const problem = (e: unknown) => (e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : e ? 'Erro inesperado.' : null);
