/**
 * Tells a new installation from one that had data and lost its database
 * (QA-001 BKP-010; owner decision D6). What says so has to live outside the
 * database: a mark in the files volume, written once the installation has users.
 * Any other content there counts too, for an installation that loses the database
 * before it ever had the mark. In doubt the answer is never «new»: an error
 * reading the volume is thrown, and the callers stay closed.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const INSTALLATION_MARKER = '.home-erp-installation';

/** What a new volume may already hold: the folder some file systems create. */
const NOT_EVIDENCE = new Set(['lost+found']);

export type DatabaseState = 'missing' | 'blank' | 'no-users' | 'has-users';
export type BootDecision = 'start' | 'start-and-mark' | 'refuse';

export function storageDir(): string {
  return resolve(process.env.STORAGE_DIR ?? 'data/files');
}

export async function installationEvidence(dir: string): Promise<boolean> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  return entries.some((entry) => !NOT_EVIDENCE.has(entry));
}

export async function markInstallation(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  try {
    const note = 'This installation has users. If its database is lost, the API refuses to start empty.\n';
    await writeFile(join(dir, INSTALLATION_MARKER), note, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

export function bootDecision(state: DatabaseState, evidence: boolean): BootDecision {
  if (state === 'has-users') return 'start-and-mark';
  return evidence ? 'refuse' : 'start';
}
