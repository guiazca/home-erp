// Compact view of a races/kill9 JSONL file. usage: node summarize.mjs <file>
import { readFileSync } from 'node:fs';
for (const l of readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (!l.startsWith('{')) { if (l.trim()) console.log('RAW', l.slice(0, 200)); continue; }
  const r = JSON.parse(l);
  if (r.calibrationMs !== undefined) console.log(`${r.name} | cal ${r.calibrationMs}ms | rounds ${r.rounds} | afterKill ${JSON.stringify(r.afterKill)} sawResponse ${r.clientSawResponse} partials ${r.partials.join(',')} | retry ${JSON.stringify(r.retryStatuses)} | after ${JSON.stringify(r.afterRetry)} | extraKill ${JSON.stringify(r.extraAfterKill)} | extraRetry ${JSON.stringify(r.extraAfterRetry)} | viol ${JSON.stringify(r.violations)} err ${JSON.stringify(r.errors)}`);
  else console.log(`${r.name} | ${r.violatingRounds}/${r.rounds} violating | ${Object.entries(r.outcomes ?? {}).slice(0, 4).map(([k, v]) => `${k}x${v}`).join(' ')} | 5xx ${JSON.stringify(r.server5xx)}${r.errors?.length ? ' | harness errors ' + JSON.stringify(r.errors) : ''}`);
}
