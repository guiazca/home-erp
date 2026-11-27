// BKP-003 and BKP-006 cross-check. node XBKP-bkp003-006.mjs <stackN> <ver> <delete|corrupt>
// Fresh stack (no users). Exit 1 = BKP-003 or BKP-006 present.
import fs from 'node:fs';
import { stack, setup, job, sleep } from '../harness/xlib.mjs';
const [n, ver, mode = 'delete'] = process.argv.slice(2);
const s = stack(n, ver); const ctx = await setup(s); const c = ctx.client;
const KEEP = 3;
await c.put('/backup/config', { retention: { keepLast: KEEP } });
const regular = () => s.listDir().filter((x) => /^home-erp-\d{8}T\d{6}Z$/.test(x));
const backup = async () => { await sleep(1100); return job(c, '/backup/backups'); };
const rehearse = async (name) => (await job(c, `/backup/backups/${name}/rehearse`)).status;
console.log('== BKP-003', mode);
const good = [];
for (let i = 0; i < 3; i++) good.push((await backup()).backupName);
console.log('good sets:', good.join(' '), 'rehearse newest:', await rehearse(good[2]));
const [rel] = s.sql(`select "householdId" || '/' || "storageKey" from file_objects limit 1`).split('\n');
const dmg = mode === 'delete' ? `rm -- "/data/files/${rel}"` : `printf 'X' | dd of="/data/files/${rel}" bs=1 count=1 conv=notrunc status=none`;
const d = s.agent(dmg); console.log(`damaged original (${mode}) rc=${d.status}`);
let all = true;
for (let i = 0; i < KEEP; i++) {
  const b = await backup();
  const v = await job(c, `/backup/backups/${b.backupName}/verify`);
  const r = await rehearse(b.backupName);
  console.log(`after damage #${i + 1}: backup=${b.status} verify=${v.status} rehearse=${r} sets=${regular().length} goodLeft=${regular().filter((x) => good.includes(x)).length}`);
  all = all && b.status === 'succeeded' && v.status === 'succeeded' && r === 'failed';
}
const left = regular(); const verdicts = [];
for (const x of left) verdicts.push(await rehearse(x));
const bkp003 = all && left.every((x) => !good.includes(x)) && verdicts.every((v) => v === 'failed');
console.log(`remaining=${left.length} restorable=${verdicts.filter((v) => v === 'succeeded').length} => BKP-003 ${bkp003 ? 'PRESENT' : 'absent'}`);
const list = (await c.get('/backup/backups')).json;
console.log('UI list flags:', JSON.stringify(list.map((b) => ({ complete: b.complete, lastVerifyOk: b.lastVerify?.ok }))));
const jl = (await c.get(`/backup/jobs?limit=200`)).json.filter((j) => j.kind === 'backup');
console.log('backup job statuses:', JSON.stringify(jl.map((j) => j.status)));

console.log('== BKP-006');
// restore the damaged original so that new sets are good again
const keepSet = left.at(-1);
s.agent(`mkdir -p /tmp/x && tar xzf /backups/default/${keepSet}/files.tar.gz -C /tmp/x`);
let bkp006 = false;
async function trial(label, folders, populate) {
  for (const x of fs.readdirSync(s.backupsDir)) fs.rmSync(`${s.backupsDir}/${x}`, { recursive: true, force: true });
  for (const f of folders) { fs.mkdirSync(`${s.backupsDir}/${f}`); populate?.(f); }
  const b = await backup();
  const exists = b.backupName && fs.existsSync(`${s.backupsDir}/${b.backupName}`);
  console.log(`${label}: job=${b.status} new=${b.backupName} newSetStillOnDisk=${exists} dir=[${s.listDir().join(' ')}]`);
  return b.status === 'succeeded' && !exists;
}
const fut = ['home-erp-20990101T000000Z', 'home-erp-20990102T000000Z', 'home-erp-20990103T000000Z'];
bkp006 = await trial(`${KEEP} empty future-dated folders (keepLast=${KEEP})`, fut) || bkp006;
bkp006 = await trial(`${KEEP} empty invalid-name folders matching the glob`, ['home-erp-XXXXXXXXTXXXXXXZ', 'home-erp-YYYYYYYYTYYYYYYZ', 'home-erp-old-copyTbackupZ']) || bkp006;
await trial(`${KEEP - 1} future-dated folders (below keepLast)`, fut.slice(0, KEEP - 1));
await trial(`${KEEP} folders renamed with suffix (not matching glob)`, ['home-erp-20990101T000000Z-copy', 'home-erp-20990102T000000Z-copy', 'home-erp-20990103T000000Z-copy']);
const b2 = await backup();
console.log(`next backup after previous trial: job=${b2.status} onDisk=${fs.existsSync(`${s.backupsDir}/${b2.backupName}`)}`);
for (const x of fs.readdirSync(s.backupsDir)) fs.rmSync(`${s.backupsDir}/${x}`, { recursive: true, force: true });
console.log(`=> BKP-006 ${bkp006 ? 'PRESENT' : 'absent'}`);
process.exit(bkp003 || bkp006 ? 1 : 0);
