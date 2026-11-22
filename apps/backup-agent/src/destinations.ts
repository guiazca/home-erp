import fs from 'node:fs';
import type { Destination } from './config';

/** Pontos de montagem a partir do conteúdo de /proc/self/mountinfo. */
export function mountPointsFrom(mountinfo: string): Set<string> {
  const points = new Set<string>();
  for (const line of mountinfo.split('\n')) {
    const field = line.split(' ')[4];
    if (field) points.add(field.replace(/\\([0-7]{3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8))));
  }
  return points;
}

export interface DestinationStatus {
  id: string;
  ok: boolean;
  /** Razão por que não está utilizável (sem expor caminhos do anfitrião). */
  problem: string | null;
  freeBytes: number | null;
  totalBytes: number | null;
}

/**
 * Um destino só é utilizável se existir, for um diretório gravável e — por
 * omissão — um ponto de montagem. Sem isto, um volume em falta faria os
 * backups cair no sistema de ficheiros do contentor, onde se perdem.
 */
export function checkDestination(
  dest: Destination,
  opts: { requireMount: boolean; mountinfo?: string },
): DestinationStatus {
  const bad = (problem: string): DestinationStatus => ({ id: dest.id, ok: false, problem, freeBytes: null, totalBytes: null });
  let st: fs.Stats;
  try {
    st = fs.statSync(dest.path);
  } catch {
    return bad('O diretório não existe no servidor.');
  }
  if (!st.isDirectory()) return bad('O destino não é um diretório.');
  try {
    fs.accessSync(dest.path, fs.constants.W_OK | fs.constants.R_OK);
  } catch {
    return bad('Sem permissão de leitura e escrita.');
  }
  if (opts.requireMount) {
    let info = opts.mountinfo;
    if (info === undefined) {
      try {
        info = fs.readFileSync('/proc/self/mountinfo', 'utf8');
      } catch {
        info = '';
      }
    }
    if (!mountPointsFrom(info).has(dest.path)) {
      return bad('O diretório não está montado a partir do servidor (os backups perder-se-iam com o contentor).');
    }
  }
  let freeBytes: number | null = null;
  let totalBytes: number | null = null;
  try {
    const s = fs.statfsSync(dest.path);
    freeBytes = s.bavail * s.bsize;
    totalBytes = s.blocks * s.bsize;
  } catch {
    /* sem estatísticas */
  }
  return { id: dest.id, ok: true, problem: null, freeBytes, totalBytes };
}
