// Real stop/start variant of R5: the start-up top-up (no manual generate). usage: node r5-restart.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { setup } from '../repro/_lib.mjs';
setTimeout(() => { console.error('TIMEOUT'); process.exit(2); }, 150_000).unref();
const X = new URL('..', import.meta.url).pathname;
const apiSh = (...a) => execFileSync(`${X}lib/api.sh`, a, { stdio: 'pipe', timeout: 80_000 }).toString();
const sql = (db, q) => execFileSync('docker', ['exec', 'home-erp-qa-xfd-pg', 'psql', '-U', 'qa', '-d', db, '-Atc', q], { timeout: 30_000 }).toString().trim();
for (const restartDay of ['2026-07-10', '2026-07-11']) {
  const db = `r5r_${restartDay.replaceAll('-', '')}`;
  apiSh('stop');
  sql('qa', `drop database if exists ${db} with (force)`); sql('qa', `create database ${db}`);
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: '<repo>/apps/api', env: { ...process.env, DATABASE_URL: `postgresql://qa@127.0.0.1:5451/${db}?schema=public` }, stdio: 'pipe', timeout: 60_000 });
  fs.writeFileSync(`${X}clock.txt`, '2026-01-03T12:00:00.000Z\n');
  apiSh('start', db);
  const api = await setup('http://127.0.0.1:3361');
  await api.post('/recurring', { name: 'Renda', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 10, startDate: '2026-01-01', expectedAmount: '500.00' });
  const rows = () => sql(db, `select string_agg(to_char("dueDate",'MM-DD'),',' order by "dueDate") from expected_charges`);
  console.log(`created on 2026-01-03: ${rows()}`);
  apiSh('stop');
  fs.writeFileSync(`${X}clock.txt`, `${restartDay}T12:00:00.000Z\n`);
  apiSh('start', db);
  await api.login().catch(() => api.login()); // first call may hit the old keep-alive socket
  console.log(`API restarted, today=${await api.today()}: ${rows()}`);
}
