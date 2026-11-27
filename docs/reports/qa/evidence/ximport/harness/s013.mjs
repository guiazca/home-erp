// IMP-013: large files.
import { world, csv, log, sql, must } from './lib.mjs';
const results = [];
for (const rows of [4000, 4000, 4000, 4000, 4000, 5000, 5000, 5000, 5000, 5000]) {
  const w = await world('i013');
  const body = csv(Array.from({ length: rows }, (_, i) => `2026-${String(1 + (i % 10)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')};MOVIMENTO SINTETICO ${i};-${1 + (i % 500)}.${String(i % 100).padStart(2, '0')}`));
  const t = Date.now(); const r = await w.upload(body);
  results.push({ rows, bytes: body.length, status: r.status, seconds: (Date.now() - t) / 1000 });
  log(results.at(-1));
}
log('summary: 500s =', results.filter((r) => r.status >= 500).length, 'of', results.length);
log('orphan batches / records', sql(`select status, count(*) from import_batches where "totalRecords">=4000 group by 1`));
