import fs from 'node:fs';
import path from 'node:path';
import type { Destination } from './config';

/** Único formato de nome aceite: `home-erp-<UTC>` ou `home-erp-prerestore-<UTC>`. */
export const BACKUP_NAME_RE = /^home-erp(-prerestore)?-\d{8}T\d{6}Z$/;

export function isBackupName(name: unknown): name is string {
  return typeof name === 'string' && BACKUP_NAME_RE.test(name);
}

/** Caminho de um conjunto, sempre dentro do destino autorizado. */
export function backupPath(dest: Destination, name: string): string {
  if (!isBackupName(name)) throw new Error('Nome de backup inválido.');
  const full = path.join(dest.path, name);
  if (path.dirname(full) !== dest.path) throw new Error('Caminho fora do destino.');
  return full;
}

export interface BackupSummary {
  name: string;
  kind: 'scheduled-or-manual' | 'prerestore';
  createdAt: string;
  sizeBytes: number;
  complete: boolean;
  appVersion: string | null;
  /** Sem metadados de compatibilidade (anterior à 0.2.0): exige reconhecimento explícito para restaurar. */
  legacy: boolean;
  schemaLatest: string | null;
  /** Originals missing or altered when the set was made (only a safety backup may have them): it cannot be restored. */
  originalsDamaged: number;
  /** The counts of the set show at least one user: only such a set takes part in retention. */
  holdsInstallation: boolean;
  /** Last successful restore rehearsal of this set, or null. */
  rehearsedAt: string | null;
}

function parseStamp(name: string): string {
  const m = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(name);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : '';
}

// migrations.txt só existe nos backups 0.2.0+ (meta=2); os antigos têm 5 ficheiros.
const FILES = ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS', 'INFO.txt'];

export function listBackups(dest: Destination): BackupSummary[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dest.path, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: BackupSummary[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || !BACKUP_NAME_RE.test(e.name)) continue;
    const dir = path.join(dest.path, e.name);
    let size = 0;
    let complete = true;
    for (const f of FILES) {
      try {
        const bytes = fs.statSync(path.join(dir, f)).size;
        if (bytes === 0) complete = false;
        size += bytes;
      } catch {
        complete = false;
      }
    }
    let appVersion: string | null = null;
    let legacy = true;
    let schemaLatest: string | null = null;
    let originalsDamaged = 0;
    try {
      const info = fs.readFileSync(path.join(dir, 'INFO.txt'), 'utf8');
      appVersion = /app_version=(\S+)/.exec(info)?.[1] ?? null;
      legacy = !/\bmeta=2\b/.test(info);
      schemaLatest = /schema_latest=(\S+)/.exec(info)?.[1] ?? null;
      originalsDamaged = Number(/originals_damaged=(\d+)/.exec(info)?.[1] ?? 0);
    } catch {
      /* sem INFO */
    }
    if (!legacy && !fs.existsSync(path.join(dir, 'migrations.txt'))) complete = false;
    let holdsInstallation = false;
    try {
      holdsInstallation = /^users [1-9]\d*$/m.test(fs.readFileSync(path.join(dir, 'counts.txt'), 'utf8'));
    } catch {
      /* without readable counts the set takes no part in retention */
    }
    // The script that deletes only looks for the file, so one that cannot be read counts too.
    let rehearsedAt: string | null = null;
    const mark = path.join(dir, REHEARSAL_MARK);
    if (fs.existsSync(mark)) {
      try {
        rehearsedAt = /rehearsed_utc=(\S+)/.exec(fs.readFileSync(mark, 'utf8'))?.[1] ?? 'unknown';
      } catch {
        rehearsedAt = 'unknown';
      }
    }
    out.push({
      name: e.name,
      kind: e.name.startsWith('home-erp-prerestore-') ? 'prerestore' : 'scheduled-or-manual',
      createdAt: parseStamp(e.name),
      sizeBytes: size,
      complete,
      appVersion,
      legacy,
      schemaLatest,
      originalsDamaged,
      holdsInstallation,
      rehearsedAt,
    });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** Written into a set by a successful restore rehearsal (restore-isolated.sh). */
export const REHEARSAL_MARK = 'REHEARSED';

const stampOf = (date: Date): string => `${date.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;

/**
 * The sets retention would delete: the same rule as plan_retention in
 * deploy/scripts/lib.sh, which is the one that deletes. Only complete regular sets
 * with intact originals, at least one user and a date that is not in the future
 * count; anything else is neither counted nor deleted. Beyond the newest `keepLast`, the newest
 * rehearsed set is kept too: it is the one proven to restore.
 */
export function planRetention(backups: BackupSummary[], keepLast: number, now: Date = new Date()): string[] {
  const latest = stampOf(now);
  const eligible = backups
    .filter((b) => b.kind === 'scheduled-or-manual' && b.complete && b.originalsDamaged === 0 && b.holdsInstallation)
    .filter((b) => b.name.slice('home-erp-'.length) <= latest)
    .sort((a, b) => b.name.localeCompare(a.name));
  const proven = eligible.find((b) => b.rehearsedAt !== null);
  return eligible
    .slice(keepLast)
    .filter((b) => b !== proven)
    .map((b) => b.name);
}
