// Scenario: one stored original gets damaged (disk error, manual deletion, partial volume loss).
// Do later backups notice, and does retention keep the last RESTORABLE backup?
//   node s4-retention-keeps-only-bad.mjs <delete|corrupt>
import { freshAdmin, backup, jobOn, listBackups, sleep, log, sql, agentSh, fs, path, A } from './lib.mjs';
const mode = process.argv[2] ?? 'delete';
const admin = await freshAdmin();
const account = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '10.00' })).json.id;
await admin.post('/imports', { accountId: account, filename: 'e.csv', content: 'Data;Descricao;Montante\n15-10-2026;LINHA SINTETICA;-1,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 2 } });
const good = [];
for (let i = 0; i < 2; i++) { good.push((await backup(admin)).name); await sleep(1100); }
for (const n of good) log('before damage', n, 'rehearsal', (await jobOn(admin, n, 'rehearse')).status);
const [house, key] = sql(`select "householdId", "storageKey" from file_objects limit 1`).split('|');
agentSh(mode === 'delete' ? `rm /data/files/${house}/${key}` : `printf 'x' >> /data/files/${house}/${key}`);
log(`stored original ${mode === 'delete' ? 'deleted' : 'corrupted'} on the files volume`);
const after = [];
for (let i = 0; i < 2; i++) { const j = await backup(admin); after.push({ name: j.name, backup: j.status }); await sleep(1100); }
const left = await listBackups(admin);
const states = [];
for (const b of left) states.push({ name: b.name, listedComplete: b.complete, verify: (await jobOn(admin, b.name, 'verify')).status, rehearsal: (await jobOn(admin, b.name, 'rehearse')).status });
states.forEach((s) => log(s));
const goodSurvives = left.some((b) => good.includes(b.name));
const restorable = states.filter((s) => s.rehearsal === 'succeeded').length;
log(`backups taken after the damage: ${after.map((a) => a.backup).join(',')} | good ones still present: ${goodSurvives} | restorable backups left: ${restorable}`);
fs.writeFileSync(path.join(A, 'evidence', `BKP-003-${mode}.json`), JSON.stringify({ mode, good, after, states, restorable }, null, 2));
const defect = restorable === 0;
log(defect ? 'DEFECT PRESENT: retention deleted every restorable backup, all remaining ones reported success' : 'defect absent');
process.exit(defect ? 1 : 0);
