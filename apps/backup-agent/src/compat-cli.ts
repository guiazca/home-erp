import fs from 'node:fs';
import { ALL_ACKS, evaluateCompat, unusedAcks } from './compat';

/**
 * Usado por restore-isolated.sh e restore-live.sh (modo direto):
 *   node compat-cli.js --backup-migrations f --backup-unfinished N --live-migrations f|none
 *       --metadata f|none --backup-version v --current-version v --ack a,b
 * Saída: linhas legíveis e `RESULT compat=<estado> codes=<códigos>`. Código 4 se bloqueado.
 */
const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const lines = (f: string): string[] =>
  fs
    .readFileSync(f, 'utf8')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .sort();

const need = (n: string): string => {
  const v = arg(n);
  if (v === undefined) throw new Error(`falta --${n}`);
  return v;
};

/** A count from the shell. Number('') and Number('abc') are 0 and NaN: a missing check, not a zero (L5-01). */
function count(raw: string, name: string): number {
  if (!/^\d+$/.test(raw)) throw new Error(`valor inválido para --${name}: ${JSON.stringify(raw)}`);
  return Number(raw);
}

try {
  const metaFile = need('metadata');
  const liveFile = need('live-migrations');
  const ack = new Set((arg('ack') ?? '').split(',').filter(Boolean));
  for (const a of ack) if (!(ALL_ACKS as string[]).includes(a)) throw new Error(`reconhecimento inválido: ${a}`);
  const backupVersion = arg('backup-version');
  const result = evaluateCompat({
    backupMigrations: lines(need('backup-migrations')),
    backupUnfinished: count(need('backup-unfinished'), 'backup-unfinished'),
    liveMigrations: liveFile === 'none' ? null : lines(liveFile),
    metadata:
      metaFile === 'none'
        ? null
        : { migrations: lines(metaFile), appVersion: backupVersion && backupVersion !== 'unknown' ? backupVersion : null },
    currentVersion: arg('current-version') && arg('current-version') !== 'unknown' ? (arg('current-version') ?? null) : null,
    ack,
  });
  for (const r of result.reasons) {
    out(`[compat] ${r.acknowledged ? 'reconhecido' : r.ackCode ? `exige reconhecimento «${r.ackCode}»` : 'BLOQUEIA'}: ${r.message}`);
  }
  if (result.reasons.length === 0) out('[compat] esquema idêntico ao de destino e metadados coerentes');
  // Uma confirmação pedida e não aplicável não pode desaparecer em silêncio (BKP-017).
  for (const a of unusedAcks(result, ack)) {
    out(`[compat] reconhecimento «${a}» não foi exigido por nenhum motivo deste restauro: IGNORADO (não confirma nada).`);
  }
  out(`RESULT compat=${result.status} codes=${result.reasons.map((r) => r.code).join(',') || '-'}`);
  process.exit(result.status === 'compatible' ? 0 : 4);
} catch (e) {
  console.error(`[compat] erro: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(5);
}
