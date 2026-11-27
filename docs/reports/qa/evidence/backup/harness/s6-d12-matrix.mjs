// D12 / ADR-0020, adversarial verification with direct SQL AND HTTP, before and after a restore.
// 64 members = every combination of (role, revoked, disabled) in the BACKUP x the same in the
// CURRENT state, plus identity edge cases, sessions, invitations and recovery links.
import { BASE, createClient, uniqueEmail, PASSWORD, freshAdmin, backup, restore, sleep, log, sql, dc, dcTry, waitUp, docker, container, checker, fs, path, A, mask } from './lib.mjs';
import { randomUUID, randomBytes, createHash } from 'node:crypto';

const t = checker('D12 adversarial matrix');
const NEW_PASSWORD = 'dummy-palavra-passe-atual-456';
const admin = await freshAdmin();
const hh = sql(`select "householdId" from household_memberships limit 1`);
const adminId = sql(`select id from users where email='${admin.email}'`);

// Failed logins are capped per address (30 / 10 min, in memory): restart the API before the cap.
let failures = 0;
const restartApi = async () => { docker('restart', container('api')); for (let i = 0; i < 90; i++) { const r = await fetch(`${BASE}/api/v1/instance/public`).catch(() => null); if (r?.ok) break; await sleep(700); } failures = 0; };
const room = async () => { if (failures >= 24) await restartApi(); };
const tryLogin = async (email, password) => {
  await room();
  const c = createClient(BASE);
  const r = await c.post('/auth/login', { email, password });
  if (r.status !== 200) failures++;
  if (r.status === 429) throw new Error('harness hit the throttle');
  return { status: r.status, c };
};

const invite = async (role) => (await admin.post('/invites', role ? { role } : {})).json;
const join = async (label, password = PASSWORD) => {
  const { token } = await invite();
  const c = createClient(BASE);
  const email = uniqueEmail(label);
  const r = await c.post('/auth/register', { email, password, displayName: `${label} ${randomUUID().slice(0, 8)}`, inviteToken: token });
  if (r.status >= 300) throw new Error(`join ${label}: ${r.status} ${r.text}`);
  await c.post('/auth/login', { email, password });
  return { email, c, id: sql(`select id from users where email='${email}'`) };
};

// Two real argon2 hashes: the old password and the current one.
const tpl = await join('tpl');
const OLD_HASH = sql(`select "passwordHash" from users where id='${tpl.id}'`);
await tpl.c.post('/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
const NEW_HASH = sql(`select "passwordHash" from users where id='${tpl.id}'`);
const hashVersion = sql(`select "hashVersion" from users where id='${tpl.id}'`);

const states = [];
for (const role of ['MEMBER', 'VIEWER']) for (const revoked of [false, true]) for (const active of [true, false]) states.push({ role, revoked, active });
const level = (s) => (!s.active || s.revoked ? 0 : ['OWNER', 'ADMIN', 'MEMBER'].includes(s.role) ? 2 : 1);
const label = (s) => `${s.role}${s.revoked ? '+revoked' : ''}${s.active ? '' : '+disabled'}`;
const matrix = [];
let k = 0;
for (const b of states) for (const c of states) matrix.push({ n: k++, b, c, userId: randomUUID(), memberId: randomUUID(), personId: randomUUID(), email: `matrix-${k}@exemplo.local` });
const addUser = (u, s, hash = OLD_HASH) => `
insert into users (id,email,"passwordHash","displayName","hashVersion","isActive","updatedAt") values ('${u.userId}','${u.email}','${hash}','M ${u.email}',${hashVersion},${s.active},now());
insert into people (id,"householdId","displayName","updatedAt") values ('${u.personId}','${hh}','P ${u.email}',now());
insert into household_memberships (id,"householdId","userId",role,"revokedAt","personId") values ('${u.memberId}','${hh}','${u.userId}','${s.role}',${s.revoked ? 'now()' : 'null'},'${u.personId}');`;
const setState = (u, s, hash) => `update users set "isActive"=${s.active}, "passwordHash"='${hash}' where id='${u.userId}';
update household_memberships set role='${s.role}', "revokedAt"=${s.revoked ? 'now()' : 'null'} where id='${u.memberId}';`;
sql(matrix.map((u) => addUser(u, u.b)).join('\n'));

// Edge identities that exist in the backup.
const edge = (name) => ({ userId: randomUUID(), memberId: randomUUID(), personId: randomUUID(), email: `edge-${name}@exemplo.local` });
const gone = edge('gone'), reused = edge('reused'), unknownRole = edge('unknownrole'), elevatedRole = edge('adminrole');
const full = { role: 'MEMBER', revoked: false, active: true };
sql([addUser(gone, full), addUser(reused, full), addUser(unknownRole, full), addUser(elevatedRole, { ...full, role: 'ADMIN' })].join('\n'));

// A second household (instance with more than one family), registration open at backup time.
await admin.patch('/instance/registration', { open: true });
const outsider = createClient(BASE);
const outsiderEmail = uniqueEmail('outsider');
await outsider.post('/auth/register', { email: outsiderEmail, password: PASSWORD, displayName: 'Outra casa' });

// Sessions, invitations and recovery links that exist at backup time.
const s1 = await join('sessao');
const resetUsers = { pending: await join('reset-pending'), usedAfter: await join('reset-used') };
const memberOf = async (email) => (await admin.get('/members')).json.find((m) => m.email === email);
const resetLink = async (u) => {
  const r = await admin.post(`/members/${(await memberOf(u.email)).membershipId}/password-reset`);
  const token = r.json.token ?? /recuperar=([A-Za-z0-9_-]+)/.exec(r.text)?.[1];
  if (!token) throw new Error(`no reset token in ${Object.keys(r.json ?? {})}`);
  return token;
};
const links = { pending: await resetLink(resetUsers.pending), usedAfter: await resetLink(resetUsers.usedAfter) };
const invites = { pending: (await invite()).token, usedAfter: (await invite()).token, revokedAfterEntry: await invite() };

const snap = await backup(admin);
t.check('backup taken', 'succeeded', snap.status);

// ---- decisions taken after the backup ----------------------------------------
const sAfter = createClient(BASE);
await sAfter.post('/auth/login', { email: s1.email, password: PASSWORD });
const usedInviteEmail = uniqueEmail('used-invite');
t.check('invite accepted after the backup', true, (await createClient(BASE).post('/auth/register', { email: usedInviteEmail, password: PASSWORD, displayName: `Aceite ${Date.now()}`, inviteToken: invites.usedAfter })).status < 300);
t.check('revoke invite after the backup', true, (await admin.post(`/invites/${invites.revokedAfterEntry.id}/revoke`)).status < 300);
t.check('recovery link used after the backup', 200, (await createClient(BASE).post('/auth/password-reset', { token: links.usedAfter, newPassword: NEW_PASSWORD })).status);
const links3 = await resetLink(resetUsers.pending); // issued after the backup (cancels the earlier one)
sql(matrix.map((u) => setState(u, u.c, NEW_HASH)).join('\n'));
const late = await join('posterior');
const reusedNewId = randomUUID();
sql(`delete from household_memberships where "userId" in ('${gone.userId}','${reused.userId}'); delete from users where id in ('${gone.userId}','${reused.userId}');
${addUser({ ...reused, userId: reusedNewId, memberId: randomUUID(), personId: randomUUID() }, full, NEW_HASH)}
update household_memberships set role='SOMETHING_NEW' where id='${unknownRole.memberId}';
update household_memberships set role='MEMBER' where id='${elevatedRole.memberId}';
update users set "isActive"=false where email='${outsiderEmail}';
update instance_settings set "registrationOpen"=true;`);
const adminHashNow = sql(`select "passwordHash" from users where id='${adminId}'`);

// ---- HTTP view BEFORE the restore (sample of the current state) ---------------
const httpLevel = async (email) => {
  const r = await tryLogin(email, NEW_PASSWORD);
  if (r.status !== 200) return 0;
  const read = await r.c.get('/accounts');
  if (read.status !== 200) return 0;
  const w = await r.c.post('/people', { displayName: `escrita ${randomUUID().slice(0, 12)}` });
  return w.status === 201 ? 2 : w.status === 403 ? 1 : `unexpected ${w.status}`;
};
await restartApi();
const before = [];
for (const u of matrix) before.push(await httpLevel(u.email));
t.check('before the restore, HTTP matches the current state for all 64', 0, matrix.filter((u, i) => before[i] !== level(u.c)).length);

// ---- restore ------------------------------------------------------------------
const job = await restore(admin, snap.name);
t.check('restore succeeded', 'succeeded', job.status);

const rowOf = (id) => {
  const r = sql(`select m.role, m."revokedAt" is not null, u."isActive", u."passwordHash" = '${NEW_HASH}', u."passwordHash" = '${OLD_HASH}' from users u join household_memberships m on m."userId"=u.id where u.id='${id}'`);
  if (!r) return null;
  const [role, revoked, active, isNew, isOld] = r.split('|');
  return { role, revoked: revoked === 't', active: active === 't', isNew: isNew === 't', isOld: isOld === 't' };
};
const table = [];
for (const u of matrix) table.push({ n: u.n, backup: label(u.b), current: label(u.c), after: rowOf(u.userId), expected: Math.min(level(u.b), level(u.c)) });
t.check('SQL: effective level after = min(backup, current), all 64', [], table.filter((x) => level(x.after) !== x.expected).map((x) => `${x.backup} / ${x.current} -> ${label(x.after)}`));
t.check('SQL: never more than right before the restore', 0, table.filter((x, i) => level(x.after) > level(matrix[i].c)).length);
t.check('SQL: never more than in the backup', 0, table.filter((x, i) => level(x.after) > level(matrix[i].b)).length);
t.check('SQL: every one of the 64 keeps the CURRENT password hash', 64, table.filter((x) => x.after.isNew && !x.after.isOld).length);
await restartApi();
const afterHttp = [];
for (const u of matrix) afterHttp.push(await httpLevel(u.email));
t.check('HTTP: effective level after = min(backup, current), all 64', [], matrix.map((u, i) => (afterHttp[i] === Math.min(level(u.b), level(u.c)) ? null : `${u.email} got ${afterHttp[i]}`)).filter(Boolean));
let oldWorks = 0;
for (const u of matrix) if ((await tryLogin(u.email, PASSWORD)).status === 200) oldWorks++;
t.check('HTTP: the old password works for none of the 64', 0, oldWorks);
await restartApi();

// ---- identities ----------------------------------------------------------------
t.check('user created after the backup is gone', '0', sql(`select count(*) from users where id='${late.id}'`));
t.check('... and cannot log in', 401, (await tryLogin(late.email, PASSWORD)).status);
t.check('user deleted after the backup comes back BLOCKED', [true, 401, 401], [rowOf(gone.userId).revoked, (await tryLogin(gone.email, PASSWORD)).status, (await tryLogin(gone.email, NEW_PASSWORD)).status]);
t.check('email now owned by another id: the restored old id is BLOCKED', [true, 401, 401], [rowOf(reused.userId).revoked, (await tryLogin(reused.email, PASSWORD)).status, (await tryLogin(reused.email, NEW_PASSWORD)).status]);
t.check('unknown role in the current state counts as read-only', 'VIEWER', rowOf(unknownRole.userId).role);
log('  info: ADMIN in backup, MEMBER now ->', rowOf(elevatedRole.userId).role, '(both are "full access" in ADR-0020)');
t.check('account of the other household disabled now stays disabled', 'f', sql(`select "isActive" from users where email='${outsiderEmail}'`));
t.check('registration closed in SQL and HTTP', ['f', false], [sql('select "registrationOpen" from instance_settings'), (await createClient(BASE).get('/instance/public')).json.registrationOpen]);
t.check('public registration refused', 403, (await createClient(BASE).post('/auth/register', { email: uniqueEmail('intruso'), password: PASSWORD, displayName: 'Intruso' })).status);
failures += 1;

// ---- sessions, invitations, links -----------------------------------------------
t.check('session opened before the backup never works again', 401, (await s1.c.get('/accounts')).status);
t.check('session opened after the backup never works again', 401, (await sAfter.get('/accounts')).status);
t.check('no session left active', '1', sql('select count(*) from sessions where "revokedAt" is null and "userId" = \'' + adminId + "'"));
t.check('active sessions of anybody else: only those created after the restore', '0', sql(`select count(*) from sessions where "revokedAt" is null and "userId" <> '${adminId}' and "createdAt" < (select max("occurredAt") from audit_events where action='restore.access_blocked')`));
await restartApi();
for (const [name, token] of [['pending at backup', invites.pending], ['used after backup', invites.usedAfter], ['revoked after backup', invites.revokedAfterEntry.token]]) {
  const prev = await createClient(BASE).post('/auth/invites/preview', { token }); failures++;
  const reg = await createClient(BASE).post('/auth/register', { email: uniqueEmail('reuse'), password: PASSWORD, displayName: `Reuso ${randomUUID().slice(0, 8)}`, inviteToken: token }); failures++;
  t.check(`invitation ${name}: preview and registration refused`, [true, true], [prev.status >= 400, reg.status >= 400]);
}
for (const [name, token] of [['pending at backup', links.pending], ['used after backup', links.usedAfter], ['issued after backup', links3]]) {
  const r = await createClient(BASE).post('/auth/password-reset', { token, newPassword: 'dummy-atacante-789-xyz' }); failures++;
  t.check(`recovery link ${name}: refused`, true, r.status >= 400);
}

// ---- server commands -------------------------------------------------------------
const cli = (file, ...args) => { const r = dcTry(['exec', '-T', 'api', 'node', `dist/cli/${file}`, ...args]); return { code: r.status, out: r.stdout + r.stderr }; };
const blockedRow = matrix.find((u) => u.b.revoked === false && u.c.revoked === true && u.c.active && u.b.active);
const otherBlocked = matrix.find((u) => u !== blockedRow && u.c.revoked === true && u.c.active && u.b.active && !u.b.revoked);
t.check('restore-access lists the blocked account', true, cli('restore-access.js').out.includes(blockedRow.email));
t.check('restore-access unknown email: exit 1', 1, cli('restore-access.js', 'nobody@exemplo.local').code);
t.check('reset-password refuses a blocked account', 1, cli('reset-password.js', blockedRow.email).code);
t.check('restore-access repairs one', 0, cli('restore-access.js', blockedRow.email).code);
await restartApi();
t.check('... only that one can get in, with the current password', [200, 401], [(await tryLogin(blockedRow.email, NEW_PASSWORD)).status, (await tryLogin(otherBlocked.email, NEW_PASSWORD)).status]);
const rp = cli('reset-password.js', admin.email);
const adminToken = /recuperar=([A-Za-z0-9_-]+)/.exec(rp.out)?.[1];
t.check('administrator recovery path: server command issues a link', [0, true], [rp.code, Boolean(adminToken)]);
t.check('... usable once, then refused', [200, true], [(await createClient(BASE).post('/auth/password-reset', { token: adminToken, newPassword: NEW_PASSWORD })).status, (await createClient(BASE).post('/auth/password-reset', { token: adminToken, newPassword: NEW_PASSWORD })).status >= 400]);

fs.writeFileSync(path.join(A, 'evidence', 'd12-matrix.json'), JSON.stringify(table.map((x) => ({ backup: x.backup, current: x.current, after: `${x.after.role}${x.after.revoked ? '+revoked' : ''}${x.after.active ? '' : '+disabled'}`, level: level(x.after), expected: x.expected, currentPassword: x.after.isNew })), null, 1));
t.done();
