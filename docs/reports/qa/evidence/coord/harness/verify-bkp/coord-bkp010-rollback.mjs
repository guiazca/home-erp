// Coordinator's own check of the first half of BKP-010: does the rollback claim success when PostgreSQL is down?
// Runs the SHIPPED restore-live.sh (not a copy); only a psql wrapper on PATH pauses it between the two RENAMEs.
// usage: node coord-bkp010-rollback.mjs <stackN> <ver>   (fresh stack, synthetic data). Exit 1 = defect present.
import { spawn } from 'node:child_process';
import { stack, setup, job, expense, createClient, ADMIN, PASSWORD, X, sleep } from './harness/xlib.mjs';
const [n, ver] = process.argv.slice(2);
const s = stack(n, ver); const ctx = await setup(s); const c = ctx.client;
const backup = await job(c, '/backup/backups'); if (backup.status !== 'succeeded') throw new Error('backup ' + backup.status);
const w = await expense(ctx, 'criada depois do backup', '7.00');
const snapshot = () => s.sql("select (select count(*) from users), (select count(*) from transactions), (select count(*) from financial_accounts)");
const before = snapshot();
console.log(`setup: backup ${backup.backupName}; later expense -> ${w.status}; users|transactions|accounts before = ${before}`);
const dbs = () => s.sql("select string_agg(datname || case when datallowconn then '' else ' (closed)' end, ', ' order by datname) from pg_database where datname like 'homeerp%'", 'postgres');
const Q = '/data/agent/qa-coord';
const shim = `#!/bin/bash\nfor a in "$@"; do\n  if [[ "$a" == 'ALTER DATABASE "homeerp_restore_'*'" RENAME TO "homeerp"' ]]; then\n    touch ${Q}/at-barrier\n    for i in $(seq 1 900); do [ -e ${Q}/go ] && break; /bin/sleep 0.1; done\n  fi\ndone\nexec /usr/bin/psql "$@"\n`;
const put = s.dcRaw(['exec', '-T', 'backup-agent', 'bash', '-c', `rm -rf ${Q}; mkdir -p ${Q}/bin && cat > ${Q}/bin/psql && chmod 755 ${Q}/bin/psql`], { input: shim });
if (put.status) throw new Error(put.stderr);
console.log('real psql at:', s.agent('command -v psql').stdout.trim(), '| maintenance flag before:', s.agent('test -e /data/agent/maintenance.json && echo present || echo absent').stdout.trim());
const child = spawn(`${X}/harness/stack.sh`, [n, ver, 'dc', 'exec', '-T', '-e', `HOME_ERP_VERSION=${ver}`, 'backup-agent', 'bash', '-c',
  `${s.agentPrelude} PATH=${Q}/bin:$PATH /opt/home-erp/scripts/restore-live.sh /backups/default/${backup.backupName} --maintenance 2>&1`]);
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const done = new Promise((res) => child.on('close', res));
for (let i = 0; s.agent(`test -e ${Q}/at-barrier`).status !== 0; i++) { if (i > 300) { console.log(out.slice(-1500)); throw new Error('barrier not reached'); } await sleep(200); }
console.log('paused between the renames; databases:', dbs());
console.log('stopping PostgreSQL ...'); s.dc('stop', 'postgres');
s.agent(`touch ${Q}/go`);
const code = await done;
console.log(`restore-live.sh exit code = ${code}`);
console.log(out.split('\n').filter((l) => /^\[restore-live\]|^psql:|could not|error/i.test(l)).slice(-12).map((l) => '  ' + l.slice(0, 220)).join('\n'));
const claimsRestored = /estado anterior reposto/.test(out);
const flag = s.agent('test -e /data/agent/maintenance.json && echo present || echo absent').stdout.trim();
console.log(`claims "previous state restored" = ${claimsRestored} | write block (maintenance flag) = ${flag}`);
s.dc('start', 'postgres');
for (let i = 0; i < 60; i++) { try { s.sql('select 1', 'postgres'); break; } catch { await sleep(1000); } }
const state = dbs(); const liveExists = /(^|, )homeerp(,| \(closed\)|$)/.test(state);
console.log('PostgreSQL back; databases:', state, '| live "homeerp" exists =', liveExists);
s.dc('restart', 'api');
let up = false;
for (let i = 0; i < 90 && !up; i++) { try { up = (await fetch(`${s.BASE}/api/v1/maintenance`, { signal: AbortSignal.timeout(1500) })).status === 200; } catch { /* starting */ } if (!up) await sleep(1000); }
if (up) {
  const owner = await createClient(s.BASE).post('/auth/login', { email: ADMIN, password: PASSWORD });
  console.log(`after an API restart: databases: ${dbs()} | users|transactions|accounts live = ${snapshot()} | real owner login -> ${owner.status}`);
} else console.log('API did not answer after restart');
const present = claimsRestored && flag === 'absent' && !liveExists;
console.log(`BKP-010 first half (false rollback, block removed, live database missing): ${present ? 'PRESENT' : 'absent'}`);
process.exit(present ? 1 : 0);
