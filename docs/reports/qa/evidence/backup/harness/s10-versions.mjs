// Schema/version scenarios between 0.3.0 and the audited version, in one isolated stack.
//   (stack.sh home-erp-testupg 18095 0.3.0; fresh 0.3.0 stack already up)
import { BASE, createClient, uniqueEmail, PASSWORD, freshAdmin, backup, jobOn, sleep, log, sql, dc, dcTry, recover, maintenance, waitUp, listBackups, agentSh, checker, fs, path, A } from './lib.mjs';
const t = checker('schema and version compatibility, rollback, D12 limits');
const OLD = '0.3.0', NEW = '0.4.0-alpha.0';
const up = (v, ...extra) => { dc(['up', '-d', '--wait', '--wait-timeout', '300', ...extra], { env: { HOME_ERP_VERSION: v } }); };
const upWait = async (v) => { up(v); await waitUp(); await sleep(1500); };
const rec = (name, v, opts) => recover(name, opts, { HOME_ERP_VERSION: v });
const login = async (email, pw = PASSWORD) => { const c = createClient(BASE); const r = await c.post('/auth/login', { email, password: pw }); return { s: r.status, c }; };
const ledger = () => sql(`select (select md5(string_agg(id::text||amount::text||currency||coalesce("accountId"::text,'')||coalesce("categoryId"::text,''), ',' order by id)) from postings), (select md5(string_agg(id::text||kind::text||status::text||date::text||description, ',' order by id)) from transactions), (select count(*) from file_objects)`);
const balances = async (c) => (await c.get('/accounts')).json.map((a) => `${a.name}=${a.balance}`).sort();

const admin = await freshAdmin();
const people = {};
for (const k of ['U2', 'U3']) { const c = createClient(BASE); const email = uniqueEmail(k).toLowerCase(); await c.post('/auth/register', { email, password: PASSWORD, displayName: k }); await c.post('/auth/login', { email, password: PASSWORD }); people[k] = { email, c }; }
const cats = (await admin.get('/categories/flat')).json;
const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const acc = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100.00' })).json.id;
await admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '12.34', currency: 'EUR', date: '2026-10-01', description: 'Antes da atualizacao' });
await admin.post('/imports', { accountId: acc, filename: 'a.csv', content: 'Data;Descricao;Montante\n15-10-2026;LINHA;-1,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
const loggedOutLater = (await login(admin.email)).c; // session that will be ended after the backup
const b030 = await backup(admin);
t.check('0.3.0 backup', 'succeeded', b030.status);
const at030 = { ledger: ledger(), balances: await balances(admin) };

t.section(`upgrade to ${NEW}, then decisions taken after the 0.3.0 backup`);
await upWait(NEW);
await admin.signIn();
const CUR = 'dummy-palavra-passe-atual-admin';
await admin.post('/auth/password', { currentPassword: PASSWORD, newPassword: CUR });
await loggedOutLater.post('/auth/logout');
t.check('logged-out session is dead before any restore', 401, (await loggedOutLater.get('/accounts')).status);
t.check('harness: both users resolve by e-mail', '2', sql(`select count(*) from users where email in ('${people.U2.email}','${people.U3.email}')`));
sql(`update household_memberships set "revokedAt"=now() where "userId"=(select id from users where email='${people.U2.email}'); update household_memberships set role='VIEWER' where "userId"=(select id from users where email='${people.U3.email}'); update instance_settings set "registrationOpen"=true;`);
t.check('U2 revoked now', 401, (await login(people.U2.email)).s);
await admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '55.55', currency: 'EUR', date: '2026-11-01', description: 'DEPOIS DA ATUALIZACAO' });
const s = await admin.post(`/backup/backups/${b030.name}/restore`, { confirm: `RESTAURAR ${b030.name}`, password: CUR, acknowledge: [] });
let j; for (let i = 0; i < 90; i++) { j = (await admin.get(`/backup/jobs/${s.json.id}`)).json; if (j.status !== 'running') break; await sleep(700); }
t.check('UI restore of an OLDER-schema backup: refused before maintenance', ['failed', true, false], [j.status, /mais antigo/.test(j.error), (await maintenance()).active]);
t.check('... nothing changed', '1', sql(`select count(*) from transactions where description='DEPOIS DA ATUALIZACAO'`));

t.section('recover.sh --allow-older-schema with the NEW images (restore, then restart the API)');
const r1 = rec(b030.name, NEW, ['--allow-older-schema']);
t.check('recover.sh exit', 0, r1.code);
if (r1.code) log(r1.out.split('\n').slice(-20).join('\n'));
const during = {};
for (const [k, f] of [['health', () => fetch(`${BASE}/api/v1/instance/public`).then((r) => r.status)], ['loginAdmin', async () => (await login(admin.email, CUR)).s], ['maintenance', async () => (await maintenance()).active]]) during[k] = await f().catch(() => 0);
log('  window between recover.sh and the API restart (old schema, new code):', during);
dc(['restart', 'api'], { env: { HOME_ERP_VERSION: NEW } }); await waitUp(); await sleep(1500);
t.check('after the restart: 20 migrations, none unfinished', ['20', '0'], [sql('select count(*) from _prisma_migrations where finished_at is not null'), sql('select count(*) from _prisma_migrations where finished_at is null')]);
const a1 = await login(admin.email, CUR);
t.check('admin: current password works, backup password does not', [200, 401], [a1.s, (await login(admin.email, PASSWORD)).s]);
t.check('balances equal to the 0.3.0 backup', at030.balances, await balances(a1.c));
t.check('ledger and files rows equal to the 0.3.0 backup', at030.ledger, ledger());
t.check('U2 (revoked now) stays out: account disabled (backup has no per-household column)', [401, 'f'], [(await login(people.U2.email)).s, sql(`select "isActive" from users where email='${people.U2.email}'`)]);
const u3 = await login(people.U3.email);
t.check('U3 stays read-only', [200, 403], [u3.s, (await u3.c.post('/people', { displayName: 'escrita' })).status]);
t.check('registration closed', 'f', sql('select "registrationOpen" from instance_settings'));
const lst = dcTry(['exec', '-T', 'api', 'node', 'dist/cli/restore-access.js']).stdout;
dcTry(['exec', '-T', 'api', 'node', 'dist/cli/restore-access.js', people.U2.email]);
t.check('restore-access.js lists U2 and repairs it', [true, 200], [lst.includes(people.U2.email), (await login(people.U2.email)).s]);
const rep = await a1.c.get('/reports/monthly?month=2026-10').catch(() => ({ status: 0 }));
t.check('application works after migrating restored data: new expense + import', [201, 201], [(await a1.c.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '1.00', currency: 'EUR', date: '2026-11-02', description: 'apos restauro antigo' })).status, (await a1.c.post('/imports', { accountId: acc, filename: 'b.csv', content: 'Data;Descricao;Montante\n16-10-2026;LINHA2;-2,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } })).status]);

t.section(`documented rollback to ${OLD} (old images + pre-upgrade backup)`);
// Back to a current state with decisions that the rollback would undo.
sql(`update household_memberships set "revokedAt"=now() where "userId"=(select id from users where email='${people.U2.email}'); update users set "isActive"=true;`);
await a1.c.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '66.66', currency: 'EUR', date: '2026-11-03', description: 'REGISTADO NA VERSAO NOVA' });
const sess = (await login(admin.email, CUR)).c; await sess.post('/auth/logout');
const beforeRollback = (await listBackups(a1.c)).map((b) => b.name);
dc(['stop', 'web', 'api', 'backup-agent'], { env: { HOME_ERP_VERSION: NEW } });
const r2 = rec(b030.name, OLD, ['--allow-older-schema']);
t.check('rollback: recover.sh with 0.3.0 images', 0, r2.code);
await upWait(OLD);
t.check('rollback: ledger equal to the 0.3.0 backup', at030.ledger, ledger());
const rb = { adminBackupPassword: (await login(admin.email, PASSWORD)).s, adminCurrentPassword: (await login(admin.email, CUR)).s, revokedU2: (await login(people.U2.email)).s, registrationOpen: sql('select "registrationOpen" from instance_settings'), sessionLoggedOutAfterTheBackup: (await loggedOutLater.get('/accounts')).status };
log('  access after the rollback (0.3.0 scripts, no reconciliation):', rb);
fs.writeFileSync(path.join(A, 'evidence', 'rollback-access.json'), JSON.stringify(rb, null, 2));
const pre = fs.readdirSync(process.env.BACKUP_HOST_DIR).filter((n) => n.startsWith('home-erp-prerestore-') && !beforeRollback.includes(n)).sort().at(-1);
t.check('rollback left a safety backup of the new-version state', true, Boolean(pre));

t.section('newer-schema backup on the old version');
const c030 = createClient(BASE); await c030.post('/auth/login', { email: admin.email, password: PASSWORD });
const s2 = await c030.post(`/backup/backups/${pre}/restore`, { confirm: `RESTAURAR ${pre}`, password: PASSWORD, acknowledge: ['legacy', 'newer-version'] });
let j2; for (let i = 0; i < 90 && s2.status === 202; i++) { j2 = (await c030.get(`/backup/jobs/${s2.json.id}`)).json; if (j2.status !== 'running') break; await sleep(700); }
t.check('0.3.0 UI refuses the newer-schema backup', ['failed', true], [j2?.status, /mais recente/.test(j2?.error ?? '')]);
const r3 = rec(pre, OLD, ['--accept-legacy', '--accept-newer-version', '--allow-older-schema', '--allow-empty-target']);
t.check('0.3.0 recover.sh with every override refuses it, data intact, no maintenance', [true, false, at030.ledger], [r3.code !== 0, (await maintenance()).active, ledger()]);

t.section('re-upgrade and restore the safety backup of the rollback (documented as never rehearsed)');
await upWait(NEW);
const a2 = await login(admin.email, PASSWORD);
t.check('re-upgrade: login', 200, a2.s);
a2.c.signIn = async () => 200;
const s3 = await a2.c.post(`/backup/backups/${pre}/restore`, { confirm: `RESTAURAR ${pre}`, password: PASSWORD, acknowledge: [] });
t.check('restore of the safety backup accepted', 202, s3.status);
await sleep(2000); for (let i = 0; i < 120 && (await maintenance()).active !== false; i++) await sleep(700); await sleep(1500);
const a3 = await login(admin.email, PASSWORD);
const job3 = (await a3.c.get(`/backup/jobs/${s3.json.id}`)).json;
t.check('safety backup restored: the data registered on the new version is back', ['succeeded', '1', '1'], [job3.status, sql(`select count(*) from transactions where description='REGISTADO NA VERSAO NOVA'`), sql(`select count(*) from transactions where description='apos restauro antigo'`)]);
t.check('... U2, revoked in that backup, is out again', 401, (await login(people.U2.email)).s);
t.done();
