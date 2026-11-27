// D12 edge cases: the instance administrator differs between backup and restore.
// There is no UI/API to hand over the instance administrator, so the change is made with SQL
// (synthetic data) and every finding here is conditional on that.
import { createClient, freshAdmin, uniqueEmail, PASSWORD, backup, sql, dcTry, docker, container, sleep, waitUp, log, checker, agentSh, maintenance, fs, path, A } from './lib.mjs';
// The operator may be unable to sign in again afterwards: the job is read from the agent's own state.
async function restore(c, name) {
  const s = await c.post(`/backup/backups/${name}/restore`, { confirm: `RESTAURAR ${name}`, password: PASSWORD, acknowledge: [] });
  if (s.status !== 202) return { error: `http ${s.status} ${s.text}` };
  for (let i = 0; i < 200; i++) {
    await sleep(700);
    const j = JSON.parse(agentSh('cat /data/agent/state.json').stdout).jobs.find((x) => x.id === s.json.id);
    if (j.status !== 'running' && (await maintenance()).active === false) return j;
  }
  throw new Error('restore did not finish');
}
const t = checker('D12 administrator edge cases');
const admin = await freshAdmin();
const id = (email) => sql(`select id from users where email='${email}'`);
const join = async (label) => { const { token } = (await admin.post('/invites', {})).json; const email = uniqueEmail(label); const c = createClient(admin.base ?? process.env.BASE_URL ?? `http://127.0.0.1:${process.env.WEB_PORT}`); await c.post('/auth/register', { email, password: PASSWORD, displayName: `${label}${Date.now()}`, inviteToken: token }); return { email, id: id(email) }; };
const B = await join('segundo');
const adminId = id(admin.email);
const restart = async () => { docker('restart', container('api')); await waitUp(); };
const row = (uid) => sql(`select m.role || '|' || (m."revokedAt" is not null) || '|' || u."isActive" from users u join household_memberships m on m."userId"=u.id where u.id='${uid}'`);
const setM = (uid, role, revoked, active) => sql(`update household_memberships set role='${role}', "revokedAt"=${revoked ? 'now()' : 'null'} where "userId"='${uid}'; update users set "isActive"=${active} where id='${uid}';`);
const setAdmin = (uid) => sql(`update instance_settings set "adminUserId"='${uid}'`);
const view = async (email) => { const c = createClient(`http://127.0.0.1:${process.env.WEB_PORT}`); const l = await c.post('/auth/login', { email, password: PASSWORD }); if (l.status !== 200) return `login ${l.status}`; return `login 200, /backup/status ${(await c.get('/backup/status')).status}, /members ${(await c.get('/members')).status}`; };
const cli = (file, ...a) => { const r = dcTry(['exec', '-T', 'api', 'node', `dist/cli/${file}`, ...a]); return `exit ${r.status}: ${(r.stdout + r.stderr).split('\n')[0].replace(/=[A-Za-z0-9_-]{20,}/, '=***')}`; };
const out = [];

const cases = [
  ['E1 current admin B was REVOKED in the backup', ['MEMBER', true, true]],
  ['E2 current admin B was READ-ONLY in the backup', ['VIEWER', false, true]],
  ['E3 current admin B was DISABLED in the backup', ['MEMBER', false, false]],
];
for (const [name, atBackup] of cases) {
  await restart();
  setAdmin(adminId); setM(adminId, 'OWNER', false, true);
  setM(B.id, ...atBackup);
  const snap = await backup(admin);
  setM(B.id, 'OWNER', false, true); setAdmin(B.id); // handover after the backup
  const operator = createClient(`http://127.0.0.1:${process.env.WEB_PORT}`);
  operator.signIn = async () => (await operator.post('/auth/login', { email: B.email, password: PASSWORD })).status;
  await operator.signIn();
  const job = await restore(operator, snap.name);
  const r = { name, restoreJob: job.status ?? job.error, instanceAdminIsB: sql(`select "adminUserId"='${B.id}' from instance_settings`), B_row_role_revoked_active: row(B.id), B_http: await view(B.email), oldAdminA_http: await view(admin.email), cliResetPasswordForB: cli('reset-password.js', B.email) };
  r.cliRestoreAccessForB = cli('restore-access.js', B.email);
  r.B_afterRestoreAccess = await view(B.email);
  log(r); out.push(r);
  setAdmin(adminId); setM(adminId, 'OWNER', false, true); setM(B.id, 'MEMBER', false, true);
  await restart(); await admin.signIn();
}

// E4: the current admin did not exist at backup time -> the backup's admin takes over,
// although the CURRENT state has that account revoked.
await restart();
setAdmin(adminId); setM(adminId, 'OWNER', false, true);
const snap = await backup(admin);
const D = await join('posterior-admin');
setM(D.id, 'OWNER', false, true); setAdmin(D.id); setM(adminId, 'OWNER', true, true);
await restart();
const before = await view(admin.email);
const dc = createClient(`http://127.0.0.1:${process.env.WEB_PORT}`);
dc.signIn = async () => (await dc.post('/auth/login', { email: D.email, password: PASSWORD })).status;
await dc.signIn();
const job = await restore(dc, snap.name);
await restart();
const r4 = { name: 'E4 current admin unknown to the backup; backup admin A revoked now', restoreJob: job.status ?? job.error, A_beforeRestore: before, A_afterRestore: await view(admin.email), A_row: row(adminId) };
log(r4); out.push(r4);
fs.writeFileSync(path.join(A, 'evidence', 'd12-admin-edges.json'), JSON.stringify(out, null, 2));
// Defect present when the CURRENT administrator ends a restore locked out or without administration.
const locked = out.filter((r) => r.B_http && !/\/backup\/status 200/.test(r.B_afterRestoreAccess));
console.log(`cases where the current administrator ends without a supported way to manage backups: ${locked.length}/3`);
process.exit(locked.length ? 1 : 0);
