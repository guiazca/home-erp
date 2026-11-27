// CON-016: when writing an uploaded file fails for lack of space, the partially created file stays on the storage
// volume with no database row (one orphan per attempt). usage: node CON-016.mjs <apiBase>
// Needs: the API started with STORAGE_DIR=$QA_STORAGE_MNT/storage, QA_STORAGE_MNT being a SMALL (<= 32 MB) volume made
// for this test (e.g. hdiutil create -size 6m -fs HFS+ x.dmg; hdiutil attach -nobrowse -mountpoint <dir> x.dmg).
import { writeFileSync, readdirSync, statSync, statfsSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { household, uniq, verdict } from './_client.mjs';
const MNT = process.env.QA_STORAGE_MNT;
const vol = MNT && statfsSync(MNT);
if (!vol || vol.bsize * vol.blocks > 32 * 1024 * 1024) { console.error('QA_STORAGE_MNT must be a dedicated volume of at most 32 MB'); process.exit(2); }
const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);
const h = await household(); const accountId = await h.account();
const body = (n) => { const t = uniq('x'); return { accountId, filename: 'f.csv', content: 'date,description,amount\n' + Array.from({ length: n }, (_, i) => `2026-11-02,${t} ${'x'.repeat(100)} ${i},-1.00`).join('\n') + '\n', mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }; };
const first = await h.c.post('/imports', body(5)); if (first.status >= 300) { console.error(`SETUP: ${first.status} ${first.text}`); process.exit(2); }
const before = walk(join(MNT, 'storage')).length;
const filler = join(MNT, 'filler.bin');
const s = statfsSync(MNT); writeFileSync(filler, Buffer.alloc(Math.max(0, s.bavail * s.bsize - 40 * 1024)));
let rs;
try { rs = [await h.c.post('/imports', body(3000)), await h.c.post('/imports', body(3000)), await h.c.post('/imports', body(3000))]; } finally { rmSync(filler); }
const listed = (await h.c.get('/imports')).json.length;
const files = walk(join(MNT, 'storage'));
const orphans = files.length - before;
verdict(orphans > 0, `statuses ${rs.map((r) => r.status)} "${rs[0].json?.detail}"; import batches listed: ${listed}; files left by the 3 failed uploads: ${orphans} (sizes ${files.map((f) => statSync(f).size).join(',')})`);
