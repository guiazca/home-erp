// IMP-014 + "confirm retry after API restart": SIGKILL the API in the middle of a confirm.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
import { world, csv, log, balance, batchRow, sql, must } from './lib.mjs';
const sh = new URL('./api.sh', import.meta.url).pathname;
const w = await world('i014');
const N = 250;
const file = csv(Array.from({ length: N }, (_, i) => `2026-${String(1 + (i % 10)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')};MOV ${i};-${1 + (i % 50)}.00`));
const expected = Array.from({ length: N }, (_, i) => BigInt(1 + (i % 50))).reduce((a, b) => a + b, 0n);
let p, p500 = 0; for (;;) { const r = await w.upload(file); if (r.status === 201) { p = r.json; break; } if (++p500 > 5) throw new Error(r.text); }
log("preview attempts that returned 500 before success:", p500);
const sels = p.records.map((r) => ({ recordId: r.id, categoryId: w.exp }));
const pending = w.confirm(p.batchId, sels).then((r) => r.status, (e) => 'connection error: ' + e.cause?.code);
const imported = () => Number(sql(`select count(*) from imported_records where "batchId"='${p.batchId}' and "isImported"`)[0][0]);
// Asynchronous polling: the confirm request above must keep flowing while we watch the database.
const count = async () => Number((await run('docker', ['exec', 'home-erp-qa-ximport-pg', 'psql', '-U', 'qa', '-d', 'ximp', '-Atc', `select count(*) from imported_records where "batchId"='${p.batchId}' and "isImported"`])).stdout);
for (let i = 0; i < 400 && (await count()) < 40; i++);
execFileSync(sh, ['stop', 'KILL']);
log('client saw:', await pending);
const audit = () => sql(`select action, count(*) from audit_events where "entityId"='${p.batchId}' group by 1`);
log('after kill: stored lines', imported(), 'bank', balance(w.bank), 'batch [status,total,dup,imported,confirmedAt?]', batchRow(p.batchId), 'batch audit events', audit());
log(execFileSync(sh, ['start']).toString().trim());
const hist = must(await w.c.get('/imports')).find((b) => b.id === p.batchId);
log('history shown by API', { status: hist.status, importedRecords: hist.importedRecords, confirmedAt: hist.confirmedAt });
// retry of the very same confirm after the restart
const retry = must(await w.confirm(p.batchId, sels));
log('retry same batch:', retry, 'bank', balance(w.bank), 'oracle', `-${expected}.00 / ${N}`, 'batch', batchRow(p.batchId), audit());
const dupKeys = sql(`select count(*) from (select "importedRecordId" from transactions where "importedRecordId" is not null group by 1 having count(*)>1) x`);
log('records with 2 movements', dupKeys);
