// STORAGE_DIR on a full volume (small disk image inside the agent folder) and without permission.
// usage: node storagefail.mjs <mountpoint-of-own-small-image>   (API on 3344, database "dbfail", NODE_ENV=production)
import { writeFileSync, readdirSync, statSync, statfsSync, chmodSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { household, must, sql, uniq } from './lib.mjs';
import { startApi, ROOT } from './apiproc.mjs';
const MNT = process.argv[2], DB = 'dbfail';
if (!MNT?.startsWith(ROOT)) throw new Error('mountpoint must be inside the agent folder');
if (statfsSync(MNT).bsize * statfsSync(MNT).blocks > 32 * 1024 * 1024) throw new Error('refusing: this is not the small image');
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const free = () => { const s = statfsSync(MNT); return s.bavail * s.bsize; };
const dir = join(MNT, 'storage'); mkdirSync(dir, { recursive: true });
const PORT = Number(process.env.QA_PORT ?? 3344);
const api = await startApi({ port: PORT, db: DB, env: { STORAGE_DIR: dir, NODE_ENV: 'production', CORS_ORIGINS: `http://127.0.0.1:${PORT}` }, log: 'api-storage.log' });
const hh = await household(api.base); const c = hh.c; const A = await hh.account('A');
const body = (lines) => { const tag = uniq('st'); return { accountId: A, filename: 'f.csv', content: 'date,description,amount\n' + Array.from({ length: lines }, (_, i) => `2026-11-02,${tag} ${'x'.repeat(100)} ${i},-1.00`).join('\n') + '\n', mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }; };
const state = () => { const [[files, batches]] = sql(`select (select count(*) from file_objects where "householdId"='${hh.id}'),(select count(*) from import_batches where "householdId"='${hh.id}')`, DB); const blobs = walk(dir).filter((f) => f.includes(hh.id)); return { fileRows: Number(files), batches: Number(batches), blobs: blobs.length, blobSizes: blobs.map((f) => statSync(f).size) }; };
const show = (label, r) => console.log(JSON.stringify({ label, status: r.status, body: r.status >= 300 ? { title: r.json?.title, detail: r.json?.detail } : undefined, ...state() }));
show('control import (space available)', await c.post('/imports', body(50)));
// fill only the small image, leaving ~40 KB
const filler = join(MNT, 'filler.bin'); let size = Math.max(0, free() - 40 * 1024);
writeFileSync(filler, Buffer.alloc(size));
console.log(JSON.stringify({ freeBytesAfterFill: free() }));
const big = body(3000); // ~390 KB
const r1 = await c.post('/imports', big); show('disk full: import preview', r1);
const r2 = await c.post('/imports', big); show('disk full: same request again', r2);
const r3 = await c.post('/transactions/expense', { accountId: A, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date: '2026-11-20', description: 'sem disco' }); show('disk full: ordinary expense still works', r3);
console.log(JSON.stringify({ label: 'health during disk full', status: (await fetch(`${api.base}/health/ready`)).status }));
rmSync(filler);
show('space freed: retry', await c.post('/imports', big));
// permissions
chmodSync(join(dir, hh.id), 0o500);
try { show('household directory read-only: import preview', await c.post('/imports', body(10))); } finally { chmodSync(join(dir, hh.id), 0o700); }
chmodSync(dir, 0o000);
try { const x = await c.post('/imports', body(10)); console.log(JSON.stringify({ label: 'STORAGE_DIR mode 000: import preview', status: x.status, title: x.json?.title, detail: x.json?.detail })); console.log(JSON.stringify({ label: 'STORAGE_DIR mode 000: health', status: (await fetch(`${api.base}/health/ready`)).status })); } finally { chmodSync(dir, 0o700); }
show('permissions restored', await c.post('/imports', body(10)));
console.log(JSON.stringify({ apiAlive: api.alive }));
await api.kill();
