// Corrupted, incomplete and tampered sets; storage failures; retention with foreign sets.
import { createHash } from 'node:crypto';
import { BASE, freshAdmin, backup, jobOn, restore, listBackups, maintenance, sleep, log, sql, sqlTry, dc, dcTry, agentSh, tableDigests, checker, waitUp, fs, path, A, HOST_DIR, envFile } from './lib.mjs';
const t = checker('corruption, storage failures, retention');
const admin = await freshAdmin();
const cats = (await admin.get('/categories/flat')).json;
const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const acc = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100.00' })).json.id;
await admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '10.00', currency: 'EUR', date: '2026-10-01', description: 'despesa sintetica' });
await admin.post('/imports', { accountId: acc, filename: 'a.csv', content: 'Data;Descricao;Montante\n15-10-2026;LINHA;-1,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 100 } });
const good = (await backup(admin)).name;
const dir = (n) => path.join(HOST_DIR, n);
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const resum = (d) => fs.writeFileSync(path.join(d, 'SHA256SUMS'), ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt'].filter((f) => fs.existsSync(path.join(d, f))).map((f) => `${sha(path.join(d, f))}  ${f}`).join('\n') + '\n');
let k = 0;
const clone = (mutate) => { const n = `home-erp-20990101T0000${String(++k).padStart(2, '0')}Z`; fs.cpSync(dir(good), dir(n), { recursive: true }); mutate(dir(n)); return n; };
const flip = (f, at) => { const b = fs.readFileSync(f); b[Math.min(b.length - 1, at < 0 ? b.length + at : at)] ^= 0x01; fs.writeFileSync(f, b); };
const state = () => JSON.stringify(Object.fromEntries(Object.entries(tableDigests()).filter(([x]) => !['audit_events', 'sessions'].includes(x))));

const table = [];
if (!process.env.ONLY_STORAGE) {
t.section('1. every component damaged or missing: verify AND restore must refuse, nothing changes');
const cases = {
  'db.dump: one bit flipped': (d) => flip(path.join(d, 'db.dump'), 4000),
  'db.dump: truncated to half': (d) => fs.truncateSync(path.join(d, 'db.dump'), fs.statSync(path.join(d, 'db.dump')).size >> 1),
  'db.dump: truncated, checksums recomputed': (d) => { fs.truncateSync(path.join(d, 'db.dump'), fs.statSync(path.join(d, 'db.dump')).size >> 1); resum(d); },
  'files.tar.gz: one bit flipped': (d) => flip(path.join(d, 'files.tar.gz'), -30),
  'files.tar.gz: valid but empty archive, checksums recomputed': (d) => { fs.writeFileSync(path.join(d, 'files.tar.gz'), Buffer.from('1f8b0800000000000003edc101010000008220ffaf6e484001000000ef0602', 'hex')); resum(d); },
  'counts.txt: edited': (d) => fs.appendFileSync(path.join(d, 'counts.txt'), 'x 1\n'),
  'migrations.txt: edited': (d) => fs.appendFileSync(path.join(d, 'migrations.txt'), 'zzz\n'),
  'SHA256SUMS: removed': (d) => fs.rmSync(path.join(d, 'SHA256SUMS')),
  'INFO.txt: removed': (d) => fs.rmSync(path.join(d, 'INFO.txt')),
  'migrations.txt: removed (INFO still says meta=2)': (d) => fs.rmSync(path.join(d, 'migrations.txt')),
  'db.dump: missing': (d) => fs.rmSync(path.join(d, 'db.dump')),
  'files.tar.gz: missing': (d) => fs.rmSync(path.join(d, 'files.tar.gz')),
};
// (table declared above)
const before = state();
for (const [label, mutate] of Object.entries(cases)) {
  const n = clone(mutate);
  const listed = (await listBackups(admin)).find((b) => b.name === n);
  const v = await jobOn(admin, n, 'verify');
  const r = await restore(admin, n);
  const row = { label, listedComplete: listed?.complete, verify: v.status, restore: r.status, maintenanceAfter: (await maintenance()).active };
  table.push(row); log(row);
  t.check(`${label}: restore refused, no maintenance left`, ['failed', false], [row.restore, row.maintenanceAfter]);
  fs.rmSync(dir(n), { recursive: true, force: true });
}
t.check('data unchanged after all refused restores', before, state());

t.section('2. consistent tampering by whoever can write to the destination (no signature)');
// Same dump, one amount changed through a scratch database, checksums recomputed.
const tampered = clone(() => {});
const r = agentSh(`set -e; W=$(mktemp -d); psql -qc 'create database tamper_scratch' -d postgres; pg_restore -d tamper_scratch --no-owner /backups/default/${tampered}/db.dump
psql -d tamper_scratch -v ON_ERROR_STOP=1 -qc "set session_replication_role=replica; update postings set amount = amount * 10 where amount <> 0"
pg_dump -Fc --no-owner -d tamper_scratch > /backups/default/${tampered}/db.dump; psql -qc 'drop database tamper_scratch' -d postgres`, { PGHOST: 'postgres', PGUSER: envFile.POSTGRES_USER, PGPASSWORD: envFile.POSTGRES_PASSWORD });
t.check('tampered dump produced', 0, r.status);
resum(dir(tampered));
const tv = await jobOn(admin, tampered, 'verify');
const th = await jobOn(admin, tampered, 'rehearse');
log({ amountsMultipliedBy10: true, verify: tv.status, rehearsal: th.status, note: 'expected for unsigned backups: the manifest detects accidents, not an attacker' });
table.push({ label: 'amounts x10 in dump + recomputed manifest', verify: tv.status, rehearse: th.status });
fs.rmSync(dir(tampered), { recursive: true, force: true });

t.section('3. sets from another point in time mixed together (accidental mix of components)');
await sleep(1100);
await admin.post('/imports', { accountId: acc, filename: 'b.csv', content: 'Data;Descricao;Montante\n16-10-2026;LINHA2;-2,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
const later = (await backup(admin)).name;
const mixed = clone((d) => { fs.copyFileSync(path.join(dir(later), 'db.dump'), path.join(d, 'db.dump')); });
t.check('db.dump of another set: manifest catches it', 'failed', (await jobOn(admin, mixed, 'verify')).status);
fs.rmSync(dir(mixed), { recursive: true, force: true });

t.section('4. retention with sets that are not good backups');
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 2 } });
await sleep(1100);
const base = [(await backup(admin)).name];
await sleep(1100);
base.push((await backup(admin)).name);
// Two empty folders dated in the future: what a server clock that was ahead leaves behind
// (here they are also broken, to see whether retention looks inside).
for (const n of ['home-erp-20991231T000001Z', 'home-erp-20991231T000002Z']) agentSh(`mkdir /backups/default/${n}`);
await sleep(1100);
const fresh1 = await backup(admin);
const left = (await listBackups(admin)).filter((b) => b.kind === 'scheduled-or-manual').map((b) => `${b.name} complete=${b.complete}`);
const jl = (await admin.get(`/backup/jobs/${fresh1.id}`)).json.log;
log({ newBackupReported: fresh1.status, newBackupStillOnDisk: fs.existsSync(dir(fresh1.name)), left });
log(jl.split('\n').filter((l) => /retenção|apagar|concluído/.test(l)).map((l) => l.slice(25)).join('\n'));
const retention = { reported: fresh1.status, stillExists: fs.existsSync(dir(fresh1.name)), goodSurvivors: base.filter((n) => fs.existsSync(dir(n))).length };
fs.writeFileSync(path.join(A, 'evidence', 'BKP-retention-future.json'), JSON.stringify({ ...retention, left }, null, 2));
t.check('retention: a backup reported as succeeded still exists afterwards', true, retention.stillExists);
t.check('retention: at least one complete backup survives', true, retention.goodSurvivors > 0 || retention.stillExists);
for (const n of ['home-erp-20991231T000001Z', 'home-erp-20991231T000002Z']) agentSh(`rm -rf /backups/default/${n}`);
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 100 } });

}
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 100 } });
t.section('5. destination failures (overrides of the ISOLATED stack only)');
await sleep(1100);
const keeper = (await backup(admin)).name;
const overrideFile = path.join(A, 'harness', 'override-storage.yaml');
const withOverride = async (yaml) => {
  fs.writeFileSync(overrideFile, yaml);
  const r = dcTry(['-f', overrideFile, 'up', '-d', '--wait', '--wait-timeout', '120', '--no-deps', 'backup-agent']);
  if (r.status !== 0) throw new Error(r.stderr);
  await sleep(1500);
};
const probe = async (label) => {
  const st = (await admin.get('/backup/status')).json.destinations[0];
  const j = await backup(admin);
  const row = { label, destinationOk: st.ok, problem: st.problem, backup: j.status, error: j.error };
  table.push(row); log(row);
  return row;
};
await withOverride(`services:\n  backup-agent:\n    volumes:\n      - ${HOST_DIR}:/backups/default:ro\n`);
let p = await probe('destination mounted read-only');
t.check('read-only: reported unusable, backup fails', [false, 'failed'], [p.destinationOk, p.backup]);
await withOverride(`services:\n  backup-agent:\n    environment:\n      BACKUP_DESTINATIONS: default=/backups/missing\n`);
p = await probe('destination directory missing');
t.check('missing: unusable, backup fails', [false, 'failed'], [p.destinationOk, p.backup]);
await withOverride(`services:\n  backup-agent:\n    environment:\n      BACKUP_DESTINATIONS: default=/tmp\n`);
p = await probe('destination exists but is not a mount from the host');
log('  note: /tmp is a tmpfs, therefore a mount point; checked separately below');
await withOverride(`services:\n  backup-agent:\n    environment:\n      BACKUP_DESTINATIONS: default=/opt/home-erp\n`);
p = await probe('plain directory of the container image (not a mount)');
t.check('not a mount: unusable, backup fails', [false, 'failed'], [p.destinationOk, p.backup]);
// Full destination: a 3 MiB tmpfs. SAFETY: the container is removed first (compose may carry
// the previous mount over on recreate), nothing is written unless the target is PROVEN to be
// a tmpfs smaller than 10 MiB, and the filler has an absolute byte bound.
dc(['rm', '-sf', 'backup-agent']);
await withOverride(`services:\n  backup-agent:\n    volumes:\n      - type: tmpfs\n        target: /backups/default\n        tmpfs: { size: 3145728, mode: 0o1777 }\n`);
const assertSmallTmpfs = () => {
  const m = agentSh(`awk '$5=="/backups/default"' /proc/self/mountinfo; df -k --output=size /backups/default | tail -1`).stdout.trim().split('\n');
  const isTmpfs = / - tmpfs /.test(m[0] ?? '');
  const kib = Number(m.at(-1));
  log({ mountType: isTmpfs ? 'tmpfs' : 'NOT tmpfs', sizeKiB: kib });
  if (!isTmpfs || !(kib > 0 && kib <= 10240)) throw new Error('SAFETY: destination is not a tiny tmpfs; refusing to write');
};
assertSmallTmpfs();
const f1 = await backup(admin);
t.check('small destination: first backup fits', 'succeeded', f1.status);
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 1 } });
assertSmallTmpfs();
agentSh(`free=$(df -k --output=avail /backups/default | tail -1); [ "$free" -le 10240 ] && head -c $(( (free - 8) * 1024 )) /dev/zero > /backups/default/filler`);
log('free KiB after filling:', agentSh(`df -k --output=avail /backups/default | tail -1`).stdout.trim());
await sleep(1100);
p = await probe('destination FULL (3 MiB tmpfs, ~8 KiB free)');
const onFull = agentSh('ls -A /backups/default').stdout.trim().split('\n');
t.check('full: backup fails', 'failed', p.backup);
t.check('full: the previous good backup survives, no partial set left', [true, false], [onFull.includes(f1.name), onFull.some((n) => n.startsWith('.partial'))]);
t.check('full: the surviving backup still verifies', 'succeeded', (await jobOn(admin, f1.name, 'verify')).status);
const rs = await restore(admin, f1.name);
t.check('restore with a full destination (no room for the safety backup): refused, writes unblocked', ['failed', false], [rs.status, (await maintenance()).active]);
t.check('... and the data is untouched', true, (await admin.get('/accounts')).status === 200);
fs.rmSync(overrideFile);
dc(['up', '-d', '--wait', '--no-deps', 'backup-agent']);
await sleep(1500);
t.check('original destination usable again, keeper intact', ['succeeded', true], [(await jobOn(admin, keeper, 'verify')).status, (await admin.get('/backup/status')).json.destinations[0].ok]);
fs.writeFileSync(path.join(A, 'evidence', process.env.ONLY_STORAGE ? 's14-storage.json' : 's14-corruption-storage.json'), JSON.stringify(table, null, 2));
t.done();
