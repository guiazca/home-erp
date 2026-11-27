// Coordinator's own check of BKP-010 (direct trigger): with the "homeerp" database missing, what does an API restart do?
// usage: node coord-bkp010.mjs <stackN> <ver>   (fresh stack, synthetic data, loopback). Exit 1 = defect present.
import { stack, setup, createClient, PASSWORD, ADMIN, sleep } from './harness/xlib.mjs';
const [n, ver] = process.argv.slice(2);
const s = stack(n, ver);
const ctx = await setup(s);
// The owner closed registration: a stranger must not be able to create a user on this instance.
s.sql('update instance_settings set "registrationOpen" = false');
const blocked = await createClient(s.BASE).post('/auth/register', { email: 'estranho-antes@exemplo.local', password: PASSWORD, displayName: 'Estranho' });
console.log('before: users =', s.sql('select count(*) from users'), '| stranger registration ->', blocked.status);
// The state an interrupted swap leaves behind: the live database is only under another name.
s.sql(`select pg_terminate_backend(pid) from pg_stat_activity where datname='homeerp'`, 'postgres');
s.sql('alter database homeerp rename to homeerp_pre_restore_coord', 'postgres');
console.log('trigger: databases =', s.sql("select string_agg(datname, ', ' order by datname) from pg_database where datname like 'homeerp%'", 'postgres'));
s.dc('restart', 'api');
let up = false;
for (let i = 0; i < 90 && !up; i++) { try { up = (await fetch(`${s.BASE}/api/v1/maintenance`, { signal: AbortSignal.timeout(1500) })).status === 200; } catch { /* starting */ } if (!up) await sleep(1000); }
console.log('api answering after restart:', up);
console.log('after: databases =', s.sql("select string_agg(datname, ', ' order by datname) from pg_database where datname like 'homeerp%'", 'postgres'));
const usersNew = s.sql('select count(*) from users');
console.log('live "homeerp" users =', usersNew, '| registrationOpen =', s.sql('select coalesce((select "registrationOpen"::text from instance_settings limit 1), \'(no row)\')'), '| real data in the renamed database: users =', s.sql('select count(*) from users', 'homeerp_pre_restore_coord'), 'accounts =', s.sql('select count(*) from financial_accounts', 'homeerp_pre_restore_coord'));
const stranger = createClient(s.BASE);
const reg = await stranger.post('/auth/register', { email: 'estranho@exemplo.local', password: PASSWORD, displayName: 'Estranho' });
await stranger.post('/auth/login', { email: 'estranho@exemplo.local', password: PASSWORD });
const admin = await stranger.get('/backup/status');
const list = await stranger.get('/backup/backups');
const owner = await createClient(s.BASE).post('/auth/login', { email: ADMIN, password: PASSWORD });
console.log(`stranger registers -> ${reg.status}; stranger GET /backup/status -> ${admin.status}; backups visible to stranger: ${Array.isArray(list.json) ? list.json.length : list.status}; real owner login -> ${owner.status}`);
const present = up && usersNew === '0' && [200, 201].includes(reg.status) && admin.status === 200;
console.log(`BKP-010 (empty database, open registration, stranger becomes instance administrator): ${present ? 'PRESENT' : 'absent'}`);
process.exit(present ? 1 : 0);
