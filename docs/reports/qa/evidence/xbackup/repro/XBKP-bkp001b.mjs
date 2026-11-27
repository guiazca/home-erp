// BKP-001 falsification + recoverability. node XBKP-bkp001b.mjs <stackN> <ver>   (run after XBKP-bkp001.mjs)
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { stack, context, job, sleep, PASSWORD, COUNT_SQL } from '../harness/xlib.mjs';
const [n, ver] = process.argv.slice(2);
const s = stack(n, ver); const ctx = await context(s); const c = ctx.client;
const partialDump = () => { for (const e of fs.readdirSync(s.backupsDir)) if (e.startsWith('.partial-')) { try { return fs.statSync(`${s.backupsDir}/${e}/db.dump`).size; } catch { return -1; } } return null; };
async function during(label, write) {
  await sleep(1100);
  const start = (await c.post('/backup/backups')).json;
  let size; do { await sleep(10); size = partialDump(); } while (!(size > 4096));
  const w = await write();
  let j; do { await sleep(200); j = (await c.get(`/backup/jobs/${start.id}`)).json; } while (j.status === 'running');
  const r = await job(c, `/backup/backups/${j.backupName}/rehearse`);
  console.log(`${label}: write=${w.status} job=${j.status} rehearse=${r.status}`);
}
const one = s.sql(`select id from transactions where description like 'during dump%' limit 1`);
const incomeCat = (await c.get('/categories/flat')).json.filter((x) => x.type === 'EXPENSE' && x.parentId)[1].id;
await during('UPDATE only (rename account, counted table)', () => c.patch(`/accounts/${ctx.accountId}`, { name: 'Conta QA ' + Date.now() }));
await during('PATCH transaction category', () => c.patch(`/transactions/${one}/category`, { categoryId: incomeCat }));
await during('DELETE a transaction', () => c.raw('DELETE', `/transactions/${one}`));
await during('INSERT in NON-counted table (category)', () => c.post('/categories', { name: 'Cat QA ' + Date.now(), type: 'EXPENSE' }));
await during('login (sessions table)', () => c.post('/auth/login', { email: 'admin@exemplo.local', password: PASSWORD }));
// --- recoverability of the bad set
const bad = fs.readFileSync(`${s.D}/bad-backup.txt`, 'utf8').trim();
console.log('bad set:', bad);
console.log(fs.readFileSync(`${s.D}/bad-rehearse.log`, 'utf8').split('\n').filter((l) => /^\S+ [-+@]|FALHA|ERRO/.test(l)).join('\n'));
// a) restore attempt through the product: must be refused before changing anything
const before = s.sql(COUNT_SQL);
const rr = await c.post(`/backup/backups/${bad}/restore`, { confirm: `RESTAURAR ${bad}`, password: PASSWORD });
let rj = rr.json; if (rr.status === 202) do { await sleep(300); rj = (await c.get(`/backup/jobs/${rr.json.id}`)).json; } while (rj.status === 'running');
console.log(`product restore of bad set: http=${rr.status} job=${rj.status} error=${rj.error}; live counts unchanged=${before === s.sql(COUNT_SQL)}; dbs=${s.dbs().replace(/\n/g, '; ')}`);
// b) the dump itself, by hand, into a scratch database
s.sql('drop database if exists qa_scratch', 'postgres'); s.sql('create database qa_scratch', 'postgres');
const pr = s.agent(`pg_restore -d qa_scratch --no-owner --exit-on-error < /backups/default/${bad}/db.dump && echo RESTORED`);
console.log('manual pg_restore:', pr.stdout.trim(), pr.stderr.trim().slice(0, 300), 'rc', pr.status);
const dumpCounts = s.sql(COUNT_SQL, 'qa_scratch').replace(/\|/g, ' ');
console.log('counts.txt           :', fs.readFileSync(`${s.backupsDir}/${bad}/counts.txt`, 'utf8').trim().replace(/\n/g, ', '));
console.log('counts inside dump   :', dumpCounts.replace(/\n/g, ', '));
console.log('unbalanced tx in dump:', s.sql(`select count(*) from (select "transactionId" from postings group by 1 having sum(amount) <> 0) q`, 'qa_scratch'), ' tx without postings:', s.sql(`select count(*) from transactions t where not exists (select 1 from postings p where p."transactionId"=t.id)`, 'qa_scratch'));
// c) on a COPY of the set: recompute counts.txt from the dump + manifest -> rehearsal
const fix = `${s.D}/fixed-copy`; fs.rmSync(fix, { recursive: true, force: true });
fs.cpSync(`${s.backupsDir}/${bad}`, `${s.backupsDir}/zz-fixed-copy`, { recursive: true });
fs.writeFileSync(`${s.backupsDir}/zz-fixed-copy/counts.txt`, dumpCounts + '\n');
const sha = (f) => createHash('sha256').update(fs.readFileSync(`${s.backupsDir}/zz-fixed-copy/${f}`)).digest('hex');
fs.writeFileSync(`${s.backupsDir}/zz-fixed-copy/SHA256SUMS`, ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt'].map((f) => `${sha(f)}  ${f}`).join('\n') + '\n');
const iso = s.agent('/opt/home-erp/scripts/restore-isolated.sh /backups/default/zz-fixed-copy', { HOME_ERP_VERSION: ver });
console.log('rehearsal of repaired COPY rc=', iso.status, iso.stdout.trim().split('\n').slice(-3).join(' | '), iso.status ? iso.stderr.slice(-600) : '');
fs.renameSync(`${s.backupsDir}/zz-fixed-copy`, fix);
s.sql('drop database qa_scratch', 'postgres');
