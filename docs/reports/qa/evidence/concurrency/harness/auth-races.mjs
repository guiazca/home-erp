// Registration race on an empty database, invites/reset links consumed twice, revoke/downgrade during a write.
// usage: node auth-races.mjs [rounds]   (spawns its own API on 3344 against database "race")
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { client, must, sql, one, uniq, PASSWORD, rng, ok } from './lib.mjs';
import { startApi } from './apiproc.mjs';
const ROUNDS = Number(process.argv[2] ?? 20), DB = 'race';
const rand = rng(777001);
let api = await startApi({ port: 3344, db: DB });
const restart = async () => { await api.kill(); api = await startApi({ port: 3344, db: DB }); };
const wipe = () => sql('truncate table users, households cascade; update instance_settings set "adminUserId"=null, "registrationOpen"=true; insert into instance_settings(id) values (1) on conflict do nothing;', DB);
const tally = (m, k) => (m[k] = (m[k] ?? 0) + 1);
const report = (name, o) => console.log(JSON.stringify({ name, ...o }));
const reg = (c, email, extra = {}) => c.post('/auth/register', { email, password: PASSWORD, displayName: 'Sintetico', ...extra });
async function admin() {
  wipe(); const c = client(api.base); const email = `${uniq('adm')}@exemplo.local`;
  must(await reg(c, email), 'reg'); must(await c.post('/auth/login', { email, password: PASSWORD }), 'login');
  const me = must(await c.get('/auth/me'), 'me'); return { c, email, me, hh: one(`select "householdId" from household_memberships limit 1`, DB) };
}
async function member(a, role = 'MEMBER') {
  const inv = must(await a.c.post('/invites', { role }), 'invite'); const c = client(api.base); const email = `${uniq('mem')}@exemplo.local`;
  must(await reg(c, email, { inviteToken: inv.token }), 'reg invite'); must(await c.post('/auth/login', { email, password: PASSWORD }), 'login');
  const membershipId = one(`select m.id from household_memberships m join users u on u.id=m."userId" where u.email='${email}'`, DB);
  const cats = must(await c.get('/categories/flat'), 'cats');
  return { c, email, membershipId, cat: cats.find((x) => x.type === 'EXPENSE').id };
}

// 1. two / ten first users at the same time on an empty database
for (const n of [2, 10]) {
  const o = { rounds: 0, successes: {}, adminOutcome: {}, other: {} };
  for (let r = 0; r < ROUNDS; r++) {
    wipe(); if (r % 2) sql('delete from instance_settings', DB); // also the case of a missing settings row
    const rs = await Promise.all(Array.from({ length: n }, (_, i) => reg(client(api.base), `${uniq('first')}-${i}@exemplo.local`)));
    o.rounds++; const variant = r % 2 ? 'settings row missing (artificial)' : 'settings row present'; tally(o.successes, `${variant}: ${rs.filter(ok).length}/${n}`); rs.filter((x) => !ok(x)).forEach((x) => tally(o.other, `${variant}: ${x.status} ${x.json?.detail ?? x.text}`));
    const [[admins, adminIsFirst, households, owners]] = sql(`select (select count(*) from instance_settings where "adminUserId" is not null),
      coalesce((select (select "adminUserId" from instance_settings) = (select id from users order by pg_xact_commit_timestamp(xmin) limit 1))::text,'null'),
      (select count(*) from households), (select count(*) from household_memberships where role='OWNER')`, DB);
    tally(o.adminOutcome, `${variant}: admins=${admins} adminIsFirstCommitted=${adminIsFirst} households=${households} owners=${owners} users=${one('select count(*) from users', DB)}`);
    if (r % 2) wipe();
    if (r % 10 === 9) await restart();
  }
  report(`first-registration race x${n}`, o);
}
await restart();

// 2. same email twice (open registration)
{
  const o = { rounds: 0, outcomes: {}, bad: 0 };
  for (let r = 0; r < 10; r++) {
    wipe(); const email = `${uniq('same')}@exemplo.local`;
    const rs = await Promise.all([0, 1, 2].map(() => reg(client(api.base), email)));
    o.rounds++; tally(o.outcomes, rs.map((x) => x.status).sort().join('/'));
    if (one(`select count(*) from users`, DB) !== '1' || one(`select count(*) from households`, DB) !== '1') o.bad++;
    await restart();
  }
  report('same email registered 3x in parallel', o);
}

// 3. invite consumed twice
{
  const o = { rounds: 0, outcomes: {}, bad: 0 };
  for (let r = 0; r < 10; r++) {
    await restart(); const a = await admin(); const inv = must(await a.c.post('/invites', {}), 'inv');
    const rs = await Promise.all([0, 1, 2, 3].map(() => reg(client(api.base), `${uniq('inv')}@exemplo.local`, { inviteToken: inv.token })));
    o.rounds++; tally(o.outcomes, rs.map((x) => x.status).sort().join('/'));
    const [[users, accepted, audits]] = sql(`select (select count(*) from users),(select count(*) from household_invites where "acceptedAt" is not null),(select count(*) from audit_events where action='invite.accepted')`, DB);
    if (users !== '2' || accepted !== '1' || audits !== '1') o.bad++;
  }
  report('invite consumed 4x in parallel', o);
}

// 4. invite revoke vs accept
{
  const o = { rounds: 0, outcomes: {}, bad: 0 };
  for (let r = 0; r < 15; r++) {
    await restart(); const a = await admin(); const inv = must(await a.c.post('/invites', {}), 'inv');
    const [acc, rev] = await Promise.all([reg(client(api.base), `${uniq('inv')}@exemplo.local`, { inviteToken: inv.token }), (async () => { await delay(Math.floor(rand() * 120)); return a.c.post(`/invites/${inv.id}/revoke`, {}); })()]);
    o.rounds++; tally(o.outcomes, `${acc.status}/${rev.status}`);
    if (ok(acc) && ok(rev)) o.bad++;
  }
  report('invite accept vs revoke', o);
}

// 5. reset link consumed twice; two links issued in parallel
{
  const o = { rounds: 0, outcomes: {}, bad: [] , liveLinksAfterParallelIssue: {}, issueStatuses: {} };
  for (let r = 0; r < 15; r++) {
    await restart(); const a = await admin(); const m = await member(a);
    const link = must(await a.c.post(`/members/${m.membershipId}/password-reset`, {}), 'issue');
    const pw = ['nova-palavra-passe-AAAA-1', 'nova-palavra-passe-BBBB-2', 'nova-palavra-passe-CCCC-3'];
    const rs = await Promise.all(pw.map((p) => client(api.base).post('/auth/password-reset', { token: link.token, newPassword: p })));
    o.rounds++; tally(o.outcomes, rs.map((x) => x.status).sort().join('/'));
    const logins = [];
    for (const p of pw) logins.push((await client(api.base).post('/auth/login', { email: m.email, password: p })).status);
    const winner = rs.findIndex(ok);
    if (rs.filter(ok).length !== 1 || logins.filter((s) => s < 300).length !== 1 || logins[winner] >= 300) o.bad.push({ r, rs: rs.map((x) => x.status), logins });
    if (one(`select count(*) from audit_events where action='password.reset'`, DB) !== '1') o.bad.push({ r, audit: 'reset audit != 1' });
    const two = await Promise.all([0, 1].map(() => a.c.post(`/members/${m.membershipId}/password-reset`, {})));
    two.forEach((x) => tally(o.issueStatuses, x.status));
    const live = one(`select count(*) from password_reset_tokens where "usedAt" is null and "revokedAt" is null and "expiresAt">now()`, DB);
    tally(o.liveLinksAfterParallelIssue, live);
  }
  report('reset link consumed 3x; two links issued in parallel', o);
}

// 6. revoke / downgrade while writes are in flight: nothing authorised after the change commits
for (const action of ['revoke', 'downgrade']) {
  const o = { rounds: 0, writeStatuses: {}, committedAfterChange: 0, sentAfterResponseAccepted: 0, slowBodyAfterChange: {} };
  for (let r = 0; r < 10; r++) {
    await restart(); const a = await admin(); const m = await member(a);
    const acc = must(await a.c.post('/accounts', { name: 'A', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100' }), 'acc').id;
    const body = () => ({ accountId: acc, categoryId: m.cat, amount: '1.00', currency: 'EUR', date: '2026-11-26', description: uniq('w') });
    // a slow request: headers and half of the body sent before the change, the rest after it
    const payload = JSON.stringify(body());
    let slowDone;
    const slow = new Promise((res) => { slowDone = res; });
    const u = new URL(api.base);
    const req = http.request({ host: u.hostname, port: u.port, method: 'POST', path: '/api/v1/transactions/expense', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), cookie: m.c.cookie } }, (resp) => { resp.resume(); slowDone(resp.statusCode); });
    req.write(payload.slice(0, 20));
    const writes = []; let stop = false; let changedAt = 0;
    const pump = (async () => { while (!stop) { const sent = Date.now(); writes.push(m.c.post('/transactions/expense', body()).then((x) => ({ x, sent }))); await delay(4); if (writes.length > 80) break; } })();
    await delay(30 + Math.floor(rand() * 60));
    const ch = action === 'revoke' ? await a.c.post(`/members/${m.membershipId}/revoke`, { reason: 'sintetico' }) : await a.c.patch(`/members/${m.membershipId}`, { role: 'VIEWER' });
    changedAt = Date.now(); must(ch, action);
    await delay(60); stop = true; await pump;
    req.end(payload.slice(20)); tally(o.slowBodyAfterChange, await slow);
    for (const { x, sent } of await Promise.all(writes)) { tally(o.writeStatuses, x.status); if (sent > changedAt + 1 && ok(x)) o.sentAfterResponseAccepted++; }
    const auditAction = action === 'revoke' ? 'member.access_revoked' : 'member.role_changed';
    o.committedAfterChange += Number(one(`select count(*) from transactions where pg_xact_commit_timestamp(xmin) > (select pg_xact_commit_timestamp(xmin) from audit_events where action='${auditAction}' limit 1)`, DB));
    o.rounds++;
    if (action === 'downgrade' && !o.roles) o.roles = one(`select role from household_memberships where id='${m.membershipId}'`, DB);
  }
  report(`${action} during writes`, o);
}

// 7. login racing revocation: no session may be usable afterwards
{
  const o = { rounds: 0, outcomes: {}, usableAfter: 0, usableAfterRestoreWithoutLogin: 0 };
  for (let r = 0; r < 10; r++) {
    await restart(); const a = await admin(); const m = await member(a);
    const clients = [0, 1, 2, 3].map(() => client(api.base));
    const logins = clients.map(async (c) => { await delay(Math.floor(rand() * 40)); return c.post('/auth/login', { email: m.email, password: PASSWORD }); });
    const rev = (async () => { await delay(Math.floor(rand() * 60)); return a.c.post(`/members/${m.membershipId}/revoke`, {}); })();
    const rs = await Promise.all([...logins, rev]);
    o.rounds++; tally(o.outcomes, rs.map((x) => x.status).join('/'));
    for (const c of clients) if (ok(await c.get('/accounts'))) o.usableAfter++;
    must(await a.c.post(`/members/${m.membershipId}/restore`, {}), 'restore');
    for (const c of clients) if (c.cookie && ok(await c.get('/accounts'))) o.usableAfterRestoreWithoutLogin++;
  }
  report('login vs revoke (then restore)', o);
}
await api.kill();
