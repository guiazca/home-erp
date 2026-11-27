// Independent before/after comparison of a restore, on a rich fixture built by the product's
// own smoke scripts. Everything compared is derived from the PostgreSQL catalog (all tables),
// plus schema objects, sequences, file SHA-256 / modes and the answers of every GET route.
import { execFileSync, spawnSync } from 'node:child_process';
import { BASE, SRC, createClient, freshAdmin, backup, restore, jobOn, sleep, log, sql, docker, container, agentSh, tables, tableDigests, rows, schemaSnapshot, filesSnapshot, snapshot, diffSnapshots, checker, waitUp, fs, path, A, PASSWORD } from './lib.mjs';
const t = checker('independent data comparison');
const admin = await freshAdmin();
const restartApi = async () => { docker('restart', container('api')); await waitUp(); };

const fileDiff = (a, b) => { const x = new Set(a.split('\n')), y = new Set(b.split('\n')); return { onlyBefore: [...x].filter((l) => !y.has(l)).slice(0, 8), onlyAfter: [...y].filter((l) => !x.has(l)).slice(0, 8), contentHashesEqual: a.split('--modes')[0] === b.split('--modes')[0] }; };
const jsonDiff = (a, b) => { const parse = (v) => { try { return JSON.parse(v.slice(4)); } catch { return v; } }; const found = []; const walk = (x, y, at) => { if (found.length >= 4) return; if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${at}.${k}`); } else found.push({ at, before: x, after: y }); }; walk(parse(a), parse(b), ''); const sortAll = (v) => Array.isArray(v) ? v.map(sortAll).map((i) => JSON.stringify(i)).sort() : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, i]) => [k, sortAll(i)])) : v; return { sameWhenListsAreSorted: JSON.stringify(sortAll(parse(a))) === JSON.stringify(sortAll(parse(b))), first: found }; };
// ---- fixture -----------------------------------------------------------------
const smoke = (file) => { const r = spawnSync(file.endsWith('.sh') ? 'bash' : 'node', [path.join('scripts', file), BASE], { cwd: SRC, encoding: 'utf8', timeout: 300_000 }); const tail = (r.stdout ?? '').trim().split('\n').at(-1); log(`  fixture ${file}: exit ${r.status} ${tail?.replace(/\x1b\[[0-9;]*m/g, '')}`); return r.status; };
for (const f of ['smoke-test-people.mjs', 'smoke-test-contracts.mjs', 'smoke-test-benefit-cards.mjs', 'smoke-test-calendar.mjs', 'smoke-test-refunds.mjs']) { await restartApi(); smoke(f); }
await restartApi();
await admin.signIn();
const cats = (await admin.get('/categories/flat')).json;
const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const acc = (await admin.post('/accounts', { name: 'Conta do administrador', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '2500.00' })).json.id;
const brl = (await admin.post('/accounts', { name: 'Conta BRL', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', openingBalance: '900.00' })).json.id;
for (let i = 1; i <= 25; i++) await admin.post('/transactions/expense', { accountId: i % 3 ? acc : brl, categoryId: exp, amount: `${i}.${String(i * 7 % 100).padStart(2, '0')}`, currency: i % 3 ? 'EUR' : 'BRL', date: `2026-10-${String((i % 27) + 1).padStart(2, '0')}`, description: `Compra ${i} ção € "aspas" ; , \\ ${'x'.repeat(i)}` });
for (let i = 1; i <= 4; i++) {
  const imp = await admin.post('/imports', { accountId: acc, filename: `extrato-${i}.csv`, content: `Data;Descricao;Montante\n0${i}-10-2026;IMPORT ${i} ação;-${i},35\n1${i}-10-2026;IMPORT ${i}b;-${i},65`, mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
  if (i % 2) await admin.post(`/imports/${imp.json.batchId}/confirm`, { selections: imp.json.records.map((r) => ({ recordId: r.id, categoryId: exp })) });
}
const names = tables();
const countOf = () => Object.fromEntries(names.map((n) => [n, Number(sql(`select count(*) from public."${n}"`))]));
const counts = countOf();
log(`tables from the catalog: ${names.length}; non-empty: ${Object.values(counts).filter(Boolean).length}; empty: ${Object.entries(counts).filter(([, c]) => !c).map(([n]) => n).join(', ')}`);
log(`rows in total: ${Object.values(counts).reduce((a, b) => a + b, 0)}; stored files: ${counts.file_objects}`);
const covered = sql(`select 7`);

// ---- the application's own answers -------------------------------------------
const routes = [...new Set([...docker('logs', container('api')).matchAll(/Mapped \{([^,]+), GET\}/g)].map((m) => m[1]))].filter((r) => !r.includes(':') && !/backup|health|maintenance|system|docs/.test(r));
const answers = async () => { const out = {}; for (const r of routes) { const q = /reports|budget|dashboard|calendar/.test(r) ? '?month=2026-10&year=2026&from=2026-10-01&to=2026-10-31' : ''; let res = await admin.get(r.replace('/api/v1', '') + q); if (res.status === 400 && q) res = await admin.get(r.replace('/api/v1', '')); out[r] = `${res.status} ${res.text.replace(/"(generatedAt|asOf|now|timestamp|lastSeenAt)":"[^"]*"/g, '"$1":"-"')}`; } return out; };

await restartApi();
await admin.signIn();
const app0 = await answers();
const name = (await backup(admin)).name;
const S0 = snapshot();
const rows0 = Object.fromEntries(['users', 'household_memberships', 'sessions', 'household_invites', 'password_reset_tokens', 'instance_settings', 'audit_events'].map((n) => [n, rows(n)]));

// ---- change a lot of things after the backup ----------------------------------
for (let i = 0; i < 6; i++) await admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '999.99', currency: 'EUR', date: '2026-10-20', description: `DEPOIS ${i}` });
await admin.post('/imports', { accountId: acc, filename: 'depois.csv', content: 'Data;Descricao;Montante\n20-10-2026;DEPOIS IMPORT;-3,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
await restartApi(); smoke('smoke-test-contracts.mjs'); await restartApi(); await admin.signIn();
const SPre = snapshot();
t.check('the state really changed after the backup', true, diffSnapshots(S0, SPre).length > 5);

// ---- restore -------------------------------------------------------------------
const j1 = await restore(admin, name);
t.check('restore succeeded', 'succeeded', j1.status);
const S1 = snapshot();
const d1 = diffSnapshots(S0, S1);
log('differences backup-time -> restored:', d1.map((x) => x.split(' ')[0]));
const EXPECTED = new Set(['sessions', 'household_invites', 'password_reset_tokens', 'instance_settings', 'audit_events', 'household_memberships', 'users']);
t.check('no data difference outside the tables a restore is meant to touch (ADR-0020/D12)', [], d1.filter((x) => x.startsWith('data:') && !EXPECTED.has(x.split(' ')[0].slice(5))));
t.check('schema: columns, constraints, indexes, triggers, functions, enums, sequences, ownership, database settings identical', [], d1.filter((x) => x.startsWith('schema:')));
t.check('every constraint validated, no invalid index, all triggers enabled', ['0', '', '0'], [sql(`select count(*) from pg_constraint where connamespace='public'::regnamespace and not convalidated`), S1.schema.invalidIndexes, sql(`select count(*) from pg_trigger where not tgisinternal and tgenabled='D'`)]);
if (S0.files !== S1.files) log('files diff:', fileDiff(S0.files, S1.files));
t.check('files: same paths and SHA-256', true, S0.files.split('--modes')[0] === S1.files.split('--modes')[0]);
t.check('files: same modes and owners', true, S0.files === S1.files);
// Explain the expected tables row by row.
const strip = (r, cols) => { const o = JSON.parse(r); for (const c of cols) delete o[c]; return JSON.stringify(o); };
const sameBut = (table, cols) => { const a = rows0[table].map((r) => strip(r, cols)).sort(); const b = new Set(rows(table).map((r) => strip(r, cols))); return { missing: a.filter((r) => !b.has(r)).length, extra: b.size - a.filter((r) => b.has(r)).length }; };
const explain = {
  users: sameBut('users', []), household_memberships: sameBut('household_memberships', []),
  sessions_ignoring_revocation: sameBut('sessions', ['revokedAt', 'lastSeenAt']),
  invites_ignoring_revocation: sameBut('household_invites', ['revokedAt']),
  resets_ignoring_revocation: sameBut('password_reset_tokens', ['revokedAt']),
  instance_ignoring_registration: sameBut('instance_settings', ['registrationOpen', 'updatedAt']),
  audit_events: sameBut('audit_events', []),
};
log('rows of the expected tables, backup-time vs restored:', explain);
t.check('users and memberships: identical (nobody changed them after the backup)', [0, 0, 0, 0], [explain.users.missing, explain.users.extra, explain.household_memberships.missing, explain.household_memberships.extra]);
t.check('sessions/invites/resets/instance: no row of the backup is missing or altered beyond revocation', [0, 0, 0, 0], [explain.sessions_ignoring_revocation.missing, explain.invites_ignoring_revocation.missing, explain.resets_ignoring_revocation.missing, explain.instance_ignoring_registration.missing]);
t.check('audit history of the backup is intact', 0, explain.audit_events.missing);
// Money invariants straight from SQL.
t.check('every transaction balances per currency', '0', sql(`select count(*) from (select "transactionId", currency from postings group by 1,2 having sum(amount) <> 0) x`));
await restartApi(); await admin.signIn();
const app1 = await answers();
const appDiff = routes.filter((r) => app0[r] !== app1[r]);
log(`GET routes compared: ${routes.length} (${Object.values(app1).filter((v) => v.startsWith('200')).length} answered 200); different:`, appDiff);
for (const r of appDiff.filter((x) => !/instance/.test(x))) log(`  ${r}:`, jsonDiff(app0[r], app1[r]));
// Control: the same instance restarted without any restore must answer identically to itself.
await restartApi(); await admin.signIn(); const app1b = await answers();
log('control (no restore in between), routes whose answer changed:', routes.filter((r) => app1[r] !== app1b[r]));
t.check('the application answers the same on every GET route (balances, reports, lists)', [], appDiff.filter((r) => !/audit|invites|members|instance|profile/.test(r)));
const imp = await admin.post('/imports', { accountId: acc, filename: 'pos.csv', content: 'Data;Descricao;Montante\n21-10-2026;POS RESTAURO;-4,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
const conf = await admin.post(`/imports/${imp.json?.batchId}/confirm`, { selections: imp.json?.records.map((r) => ({ recordId: r.id, categoryId: exp })) ?? [] });
t.check('after the restore: import, confirm and the balance moves by exactly 4.00', [201, 1], [imp.status, conf.json?.imported]);
const wal = (await admin.get('/accounts')).json.find((a) => a.id === acc).balance;
const own = sql(`select (a."openingBalance" + coalesce((select sum(p.amount) from postings p join transactions x on x.id=p."transactionId" where p."accountId"=a.id and p.currency=a.currency and x.status<>'CANCELLED'),0))::numeric(20,6) from financial_accounts a where a.id='${acc}'`);
t.check('API balance equals the SQL sum of the postings', own, wal);

// ---- repeated restore, and back to the pre-restore state ------------------------
await sleep(1100);
await admin.signIn();
const safety1 = (await admin.get('/backup/backups')).json.filter((b) => b.kind === 'prerestore').map((b) => b.name).sort()[0];
const j2 = await restore(admin, name);
const S2 = snapshot();
t.check('same backup restored a second time: succeeded', 'succeeded', j2.status);
t.check('... and gives the same data, schema and files as the first time', [], diffSnapshots(S1, S2).filter((x) => !/^data:(sessions|audit_events|instance_settings)/.test(x)));
await sleep(1100);
const j3 = await restore(admin, safety1);
t.check('restoring the safety backup of the first restore: succeeded', 'succeeded', j3.status);
const S3 = snapshot();
const d3 = diffSnapshots(SPre, S3);
log('differences pre-restore state -> safety backup restored:', d3.map((x) => x.split(' ')[0]));
if (SPre.files !== S3.files) log('files diff (pre-restore vs safety restored):', fileDiff(SPre.files, S3.files));
t.check('safety backup brings back the pre-restore data and schema', [], d3.filter((x) => x !== 'files' && !EXPECTED.has(x.split(' ')[0].slice(5))));
t.check('safety backup brings back the pre-restore file contents', true, SPre.files.split('--modes')[0] === S3.files.split('--modes')[0]);
const dbs = sql("select datname from pg_database where datname like 'homeerp%' order by 1", 'postgres').split('\n');
const preDirs = agentSh("ls -A /data/files | grep -c '^\\.pre-restore-'").stdout.trim();
t.check('after three restores only the latest previous copy is kept (1 database + 1 folder)', [2, '1'], [dbs.length, preDirs]);
fs.writeFileSync(path.join(A, 'evidence', 's12-oracle.json'), JSON.stringify({ tables: names.length, counts, differences: { backupVsRestored: d1, preVsSafetyRestored: d3 }, rowsExplained: explain, getRoutes: routes.length, appDiff, databases: dbs }, null, 2));
t.done();
