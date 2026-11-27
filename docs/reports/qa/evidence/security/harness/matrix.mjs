// Route x persona matrix + nested-id substitution. Usage: node matrix.mjs http://127.0.0.1:3341
import fs from 'node:fs';
import { BASE, client, register, invited, must, sql, snapshot, diffSnapshot, PASSWORD, uniq } from './lib.mjs';
import { household, resolve, countRefs, send, buildUrl } from './fixtures.mjs';
import { ROUTES } from './routes.mjs';
import { crossHousehold } from './oracle.mjs';

const OUT = process.env.QA_OUT ?? new URL('../evidence/', import.meta.url).pathname;
const AGENT_LOG = process.env.QA_AGENT_LOG;
const agentCalls = () => (AGENT_LOG && fs.existsSync(AGENT_LOG) ? fs.readFileSync(AGENT_LOG, 'utf8').split('\n').filter(Boolean).length : 0);

const admin = await register(client(), 'admin', { householdName: 'HouseA' });
const B = await register(client(), 'ownerb', { householdName: 'HouseB' }); // open registration
const C = await register(client(), 'ownerc', { householdName: 'HouseC' }); // open registration
const member = await invited(admin, 'member', 'MEMBER');
const viewer = await invited(admin, 'viewer', 'VIEWER');
const revoked = await invited(admin, 'revoked', 'MEMBER');
must(await revoked.c.get('/accounts'), 'revoked works before');
must(await admin.c.post(`/members/${revoked.membershipId}/revoke`, { reason: 'matrix' }), 'revoke');

const HA = household('HHA', admin, admin);
const HB = household('HHB', B, null);
// Sentinel data in A before anything else, to look for leaks in B's reads.
for (const k of ['expense', 'income', 'cardWithPurchase', 'bill', 'recurring', 'importBatch', 'reviewItem', 'portfolio', 'asset', 'benefitPurchase', 'calendarEvent', 'refundLink', 'budgetLine', 'rule', 'person', 'institution']) await HA.make(k);

const docs = await (await fetch(`${BASE}/api/docs-json`)).json();
const ops = Object.entries(docs.paths).flatMap(([p, v]) => Object.keys(v).map((m) => `${m.toUpperCase()} ${p.replace('/api/v1', '')}`));
const covered = new Set(ROUTES.map((r) => r.variant ?? r.key));
const missing = ops.filter((o) => !covered.has(o));
const extra = [...covered].filter((k) => !ops.includes(k));

const leakIn = (text) => {
  if (!text) return null;
  if (text.includes(HA.canary)) return 'canary';
  for (const id of HA.ids) if (text.includes(id)) return `id ${id}`;
  return null;
};

const rows = [];
const problems = [];
const problem = (route, persona, what, extraInfo = {}) => problems.push({ route, persona, what, ...extraInfo });
const SAFE = new Set(['GET', 'HEAD']);

for (const route of ROUTES) {
  const row = { key: route.key, flags: Object.keys(route).filter((k) => ['pub', 'admin', 'self', 'special'].includes(k)) };
  rows.push(row);
  let resolved;
  try {
    resolved = await resolve(route.build(), HA);
    if (route.pre) await route.pre(admin.c, resolved.req);
  } catch (e) { row.fixtureError = String(e.message); continue; }
  const req = resolved.req;
  if (route.root) { // health lives outside the /api/v1 prefix
    const r = await fetch(`${BASE}${buildUrl(req)}`); row.anon = r.status; row.legit = r.status; continue;
  }
  row.request = `${req.method} ${buildUrl(req)}`;
  let snap = snapshot();
  let calls = agentCalls();
  const attempt = async (label, c) => {
    const res = await send(c, req);
    const after = snapshot();
    const changed = diffSnapshot(snap, after);
    snap = after;
    const reached = agentCalls() - calls; calls += reached;
    return { status: res.status, changed, reached, res };
  };
  const record = (persona, o) => { row[persona] = o.status; if (o.changed.length) row[`${persona}Changed`] = o.changed; if (o.reached) row[`${persona}AgentCalls`] = o.reached; };

  if (!route.special) {
    // anonymous
    let o = await attempt('anon', client()); record('anon', o); // fresh jar: login/register must not leave a cookie behind
    if (!route.pub) {
      if (o.status !== 401) problem(route.key, 'anon', `status ${o.status}`);
      if (o.changed.length || o.reached) problem(route.key, 'anon', 'side effect', { changed: o.changed });
    }
    // revoked member (session obtained before revocation)
    if (!route.pub) {
      o = await attempt('revoked', revoked.c); record('revoked', o);
      if (o.status !== 401) problem(route.key, 'revoked', `status ${o.status}`);
      if (o.changed.length || o.reached) problem(route.key, 'revoked', 'side effect', { changed: o.changed });
    }
    // read only
    if (!route.pub && !route.self) {
      o = await attempt('viewer', viewer.c); record('viewer', o);
      if (!SAFE.has(req.method) || route.admin) {
        if (o.status !== 403) problem(route.key, 'viewer', `status ${o.status}`);
        if (o.reached) problem(route.key, 'viewer', 'reached backup agent');
      } else if (o.status >= 300) problem(route.key, 'viewer', `read refused ${o.status}`, { body: o.res.text.slice(0, 200) });
      if (o.changed.length) problem(route.key, 'viewer', 'database changed', { changed: o.changed });
    }
    // another household, with household A's ids
    if (!route.pub) {
      o = await attempt('otherHH', B.c); record('otherHH', o);
      const leak = leakIn(o.res.text);
      if (route.admin) {
        if (o.status !== 403) problem(route.key, 'otherHH', `admin route status ${o.status}`);
        if (o.reached || o.changed.length) problem(route.key, 'otherHH', 'admin side effect', { changed: o.changed });
      } else if (resolved.used.length > 0) {
        if (o.status < 300) {
          row.otherHHBody = o.res.text.slice(0, 300);
          if (!SAFE.has(req.method) || leak) problem(route.key, 'otherHH', `accepted foreign ids (${o.status})`, { leak, body: o.res.text.slice(0, 300), changed: o.changed });
        } else if (o.status >= 500) problem(route.key, 'otherHH', `status ${o.status}`);
        if (o.status >= 300 && o.changed.length) problem(route.key, 'otherHH', 'database changed on refusal', { changed: o.changed });
      }
      // Echo of an id the caller itself sent is not a leak; the canary is.
      if (o.res.text.includes(HA.canary)) problem(route.key, 'otherHH', 'LEAK canary', { body: o.res.text.slice(0, 400) });
    }
    // a full member on an admin route
    if (route.admin) {
      o = await attempt('member', member.c); record('memberOnAdmin', o);
      if (o.status !== 403) problem(route.key, 'memberOnAdmin', `status ${o.status}`);
      if (o.changed.length || o.reached) problem(route.key, 'memberOnAdmin', 'side effect', { changed: o.changed });
    }
  }
  // legitimate actor: proves the payload used above is valid
  if (!route.special) {
    const actor = route.admin ? admin.c : route.pub ? client() : member.c;
    const o = await attempt('legit', route.key === 'POST /auth/register' ? client() : route.key === 'POST /auth/login' ? client() : actor);
    record('legit', o);
    if (o.status >= 300) row.legitBody = o.res.text.slice(0, 300);
    if (SAFE.has(req.method) && o.changed.length) { row.getSideEffect = o.changed; }
  }
}

// ---- nested id substitution -------------------------------------------------
const nested = [];
for (const route of ROUTES) {
  if (route.pub || route.special) continue;
  const n = countRefs(route.build());
  for (let i = 0; i < n; i++) {
    const own = route.admin ? HA : HB;
    const foreign = route.admin ? HB : HA;
    const actor = route.admin ? admin : B;
    let r;
    try {
      r = await resolve(route.build(), own, { index: i, H: foreign });
      if (route.pre) await route.pre(actor.c, r.req);
    } catch (e) { nested.push({ key: route.key, index: i, fixtureError: String(e.message).slice(0, 300) }); continue; }
    const target = r.used.find((u) => u.index === i);
    const before = snapshot();
    const res = await send(actor.c, r.req);
    const changed = diffSnapshot(before, snapshot());
    const entry = { key: route.key, index: i, field: target.path, kind: `${target.kind}.${target.field}`, status: res.status, changed };
    const leaked = res.text.includes(foreign.canary);
    if (leaked) { entry.leak = true; problem(route.key, 'nested', `LEAK canary via ${target.path}`, { body: res.text.slice(0, 400) }); }
    if (res.status >= 500) problem(route.key, 'nested', `500 via ${target.path}`);
    if (res.status < 300) {
      entry.body = res.text.slice(0, 300);
      const usedForeignInWrite = !SAFE.has(r.req.method);
      if (usedForeignInWrite) problem(route.key, 'nested', `write accepted foreign ${target.path} (${res.status})`, { changed, body: res.text.slice(0, 300) });
    } else if (changed.length) problem(route.key, 'nested', `refused (${res.status}) but database changed via ${target.path}`, { changed });
    nested.push(entry);
  }
}

const oracle = crossHousehold();
const summary = {
  base: BASE,
  openapiOperations: ops.length, missingFromHarness: missing, harnessNotInOpenapi: extra,
  routeSpecs: rows.length,
  validPayloadProven: rows.filter((r) => r.legit >= 200 && r.legit < 300).length,
  validPayloadOperations: new Set(ROUTES.filter((r) => { const x = rows.find((y) => y.key === r.key); return x.legit >= 200 && x.legit < 300; }).map((r) => r.variant ?? r.key)).size,
  onlyReached: rows.filter((r) => !(r.legit >= 200 && r.legit < 300)).map((r) => ({ key: r.key, legit: r.legit, special: !!r.special, fixtureError: r.fixtureError, body: r.legitBody })),
  nestedCases: nested.length, nestedRefused: nested.filter((e) => e.status >= 400).length, nestedFixtureErrors: nested.filter((e) => e.fixtureError).length,
  getSideEffects: rows.filter((r) => r.getSideEffect).map((r) => ({ key: r.key, tables: r.getSideEffect })),
  crossHouseholdOracle: oracle, problems,
};
fs.writeFileSync(OUT + 'matrix-rows.json', JSON.stringify(rows, null, 1));
fs.writeFileSync(OUT + 'matrix-nested.json', JSON.stringify(nested, null, 1));
fs.writeFileSync(OUT + 'matrix-summary.json', JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
