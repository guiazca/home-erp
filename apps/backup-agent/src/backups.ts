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
        size += fs.statSync(path.join(dir, f)).size;
      } catch {
        complete = false;
      }
    }
    let appVersion: string | null = null;
    let legacy = true;
    let schemaLatest: string | null = null;
    try {
      const info = fs.readFileSync(path.join(dir, 'INFO.txt'), 'utf8');
      appVersion = /app_version=(\S+)/.exec(info)?.[1] ?? null;
      legacy = !/\bmeta=2\b/.test(info);
      schemaLatest = /schema_latest=(\S+)/.exec(info)?.[1] ?? null;
    } catch {
      /* sem INFO */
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
    });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** Conjuntos que a retenção apagaria: só `home-erp-<UTC>` completos, além dos `keepLast` mais recentes. */
export function planRetention(backups: BackupSummary[], keepLast: number): string[] {
  return backups
    .filter((b) => b.kind === 'scheduled-or-manual')
    .sort((a, b) => b.name.localeCompare(a.name))
    .slice(keepLast)
    .map((b) => b.name);
}
