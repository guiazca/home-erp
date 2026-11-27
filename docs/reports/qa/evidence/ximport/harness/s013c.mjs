// IMP-013 under modest concurrency (2 and 3 simultaneous uploads).
import { world, csv, log, sql } from './lib.mjs';
const file = (rows) => csv(Array.from({ length: rows }, (_, i) => `2026-${String(1 + (i % 10)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')};MOV ${i} ${Math.random()};-${1 + (i % 500)}.00`));
for (const conc of [2, 3]) {
  const ws = []; for (let i = 0; i < conc; i++) ws.push(await world('i013c'));
  const rs = await Promise.all(ws.map(async (w) => { const t = Date.now(); const r = await w.upload(file(5000)); return { status: r.status, s: (Date.now() - t) / 1000, accountId: w.bank }; }));
  log(`concurrency ${conc}:`, rs.map((r) => `${r.status} ${r.s}s`));
  for (const r of rs.filter((x) => x.status >= 500)) log('after 500: batches for account', sql(`select count(*) from import_batches where "accountId"='${r.accountId}'`), 'files rows', sql(`select count(*) from file_objects f join financial_accounts a on a."householdId"=f."householdId" where a.id='${r.accountId}'`));
}
