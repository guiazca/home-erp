// BKP-001 root cause: node XBKP-bkp001-cf.mjs <stackN> <ver>  (stack already set up by XBKP-bkp002.mjs)
// original backup.sh: hold the first psql AFTER pg_dump (the counts query), write once.
// counterfactual (counts in pg_dump's exported snapshot): hold pg_dump after the snapshot was exported, write once.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { stack, context, expense, job, sleep, X } from '../harness/xlib.mjs';
const [n, ver] = process.argv.slice(2);
const s = stack(n, ver); const ctx = await context(s); const c = ctx.client;
const sh = `${X}/harness/stack.sh`; const Q = '/data/agent/qa';
const putFile = (dst, body) => { const r = s.dcRaw(['exec', '-T', 'backup-agent', 'bash', '-c', `mkdir -p $(dirname ${dst}) && cat > ${dst} && chmod 755 ${dst}`], { input: body }); if (r.status) throw new Error(r.stderr); };
const shim = (tool) => `#!/bin/bash\ntouch ${Q}/at-barrier\nfor i in $(seq 1 900); do [ -e ${Q}/go ] && break; /bin/sleep 0.1; done\nexec /usr/bin/${tool} "$@"\n`;
for (const f of ['lib.sh', 'backup.sh', 'verify-backup.sh']) putFile(`${Q}/cf-snapshot/scripts/${f}`, fs.readFileSync(`${X}/harness/cf/snapshot/scripts/${f}`, 'utf8'));
async function run(script, tool) {
  s.agent(`rm -rf ${Q}/at-barrier ${Q}/go ${Q}/bin`); putFile(`${Q}/bin/${tool}`, shim(tool)); await sleep(1100);
  const child = spawn(sh, [n, ver, 'dc', 'exec', '-T', '-e', `HOME_ERP_VERSION=${ver}`, 'backup-agent', 'bash', '-c', `${s.agentPrelude} PATH=${Q}/bin:$PATH BACKUP_DIR=/backups/default ${script}`]);
  let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const done = new Promise((r) => child.on('close', r));
  const lim = Date.now() + 60000;
  while (s.agent(`test -e ${Q}/at-barrier`).status !== 0) { if (Date.now() > lim) throw new Error('barrier not reached\n' + out); await sleep(200); }
  const w = await expense(ctx, 'cf write'); s.agent(`touch ${Q}/go`); const rc = await done;
  const name = /RESULT name=(\S+)/.exec(out)?.[1]; if (!name) return `rc=${rc} ${out.slice(-300)}`;
  const r = await job(c, `/backup/backups/${name}/rehearse`);
  return `write=${w.status} rc=${rc} rehearse=${r.status}`;
}
for (let i = 0; i < 3; i++) console.log(`original       #${i}: ${await run('/opt/home-erp/scripts/backup.sh', 'psql')}`);
for (let i = 0; i < 3; i++) console.log(`counterfactual #${i}: ${await run(`${Q}/cf-snapshot/scripts/backup.sh`, 'pg_dump')}`);
s.agent(`rm -rf ${Q}`);
