// BKP-002 cross-check. node XBKP-bkp002.mjs <stackN> <ver> [barrierTrials=5] [naturalTrials=20] [seed]
// Fresh stack. (A) barrier: unmodified backup.sh, a PATH shim holds pg_dump while one import runs through the API.
// (B) natural: product backup, one import (upload only) at a random delay. (C) counterfactual copies of backup.sh.
// Exit 1 = defect present.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { stack, setup, importCsv, job, sleep, X } from '../harness/xlib.mjs';
const [n, ver, A = '5', B = '20', SEED = '77'] = process.argv.slice(2);
const s = stack(n, ver); const ctx = await setup(s); const c = ctx.client;
await c.put('/backup/config', { retention: { keepLast: 365 } });
const sh = `${X}/harness/stack.sh`;
const putFile = (dst, body) => { const r = s.dcRaw(['exec', '-T', 'backup-agent', 'bash', '-c', `mkdir -p $(dirname ${dst}) && cat > ${dst} && chmod 755 ${dst}`], { input: body }); if (r.status) throw new Error(r.stderr); };
const shim = (tool) => `#!/bin/bash\ntouch /data/agent/qa/at-barrier\nfor i in $(seq 1 900); do [ -e /data/agent/qa/go ] && break; /bin/sleep 0.1; done\nexec /usr/bin/${tool} "$@"\n`;
async function barrierRun(script, tool, tag) {
  s.agent('rm -rf /data/agent/qa/at-barrier /data/agent/qa/go /data/agent/qa/bin'); putFile(`/data/agent/qa/bin/${tool}`, shim(tool));
  await sleep(1100);
  const child = spawn(sh, [n, ver, 'dc', 'exec', '-T', '-e', `HOME_ERP_VERSION=${ver}`, 'backup-agent', 'bash', '-c', `${s.agentPrelude} PATH=/data/agent/qa/bin:$PATH BACKUP_DIR=/backups/default ${script}`]);
  let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const done = new Promise((r) => child.on('close', r));
  const lim = Date.now() + 60000;
  while (s.agent('test -e /data/agent/qa/at-barrier').status !== 0) { if (Date.now() > lim) throw new Error('barrier not reached\n' + out); await sleep(200); }
  const imp = await importCsv(ctx, `${tag}.csv`, 2, tag, false);
  s.agent('touch /data/agent/qa/go');
  const rc = await done;
  const name = /RESULT name=(\S+)/.exec(out)?.[1];
  if (!name) return { rc, out };
  const v = await job(c, `/backup/backups/${name}/verify`); const r = await job(c, `/backup/backups/${name}/rehearse`);
  const why = /MISMATCH/.test(r.log) ? 'files:MISMATCH' : /contagens diferentes/.test(r.log) ? 'counts' : '-';
  return { rc, importStatus: imp.status, name, verify: v.status, rehearse: r.status, why, countsDiffer: /contagens diferentes/.test(r.log), log: r.log };
}
const fmt = (x) => `scriptRc=${x.rc} import=${x.importStatus} verify=${x.verify} rehearse=${x.rehearse} reason=${x.why}`;
let det = 0;
console.log('(A) unmodified backup.sh, one import between files tar and pg_dump');
for (let i = 0; i < Number(A); i++) {
  const x = await barrierRun('/opt/home-erp/scripts/backup.sh', 'pg_dump', `barrier${i}`);
  console.log(`  A${i}: ${fmt(x)}`); if (x.rc === 0 && x.verify === 'succeeded' && x.rehearse === 'failed' && x.why === 'files:MISMATCH') det++;
  if (i === 0) fs.writeFileSync(`${X}/evidence/bkp002-rehearse-${ver}.log`, x.log ?? x.out);
}
console.log('(B) natural: product backup + one upload at a random delay');
let st = Number(SEED) >>> 0; const rnd = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 2 ** 32; };
let t0 = Date.now(); await sleep(1100); await job(c, '/backup/backups'); const dur = Date.now() - t0 - 1100;
const tally = {};
for (let i = 0; i < Number(B); i++) {
  await sleep(1100);
  const delay = Math.floor(rnd() * dur);
  const start = (await c.post('/backup/backups')).json;
  await sleep(delay); const imp = await importCsv(ctx, `nat${i}.csv`, 2, `nat${i}`, false);
  let j; do { await sleep(200); j = (await c.get(`/backup/jobs/${start.id}`)).json; } while (j.status === 'running');
  const r = await job(c, `/backup/backups/${j.backupName}/rehearse`);
  const why = r.status === 'succeeded' ? 'ok' : /MISMATCH/.test(r.log) ? 'files-missing(BKP-002)' : /contagens diferentes/.test(r.log) ? 'counts(BKP-001)' : 'other';
  tally[why] = (tally[why] ?? 0) + 1;
}
console.log(`  quiet backup ~${dur}ms; ${B} trials seed=${SEED}:`, JSON.stringify(tally));
console.log('(C) counterfactuals (copies in /data/agent/qa of the container)');
for (const [label, variant, tool] of [['same-snapshot counts, original order', 'snapshot', 'psql'], ['same-snapshot counts + dump BEFORE files', 'snapshot-order', 'tar']]) {
  for (const f of ['lib.sh', 'backup.sh', 'verify-backup.sh']) putFile(`/data/agent/qa/cf-${variant}/scripts/${f}`, fs.readFileSync(`${X}/harness/cf/${variant}/scripts/${f}`, 'utf8'));
  let ok = 0; const res = [];
  for (let i = 0; i < 3; i++) { const x = await barrierRun(`/data/agent/qa/cf-${variant}/scripts/backup.sh`, tool, `cf-${variant}-${i}`); res.push(x.name ? `${x.rehearse}/${x.why}` : `rc=${x.rc} ${x.out.slice(-300)}`); }
  console.log(`  ${label}: import ${tool === 'tar' ? 'between snapshot+dump and files tar' : 'between files tar and snapshot'} -> ${res.join(' , ')}`);
}
console.log(`=> barrier ${det}/${A}; BKP-002 ${det > 0 ? 'PRESENT' : 'absent'}`);
process.exit(det > 0 ? 1 : 0);
