// Scenario: ordinary writes while a backup runs. Is every backup reported as successful restorable?
//   node s1-write-during-backup.mjs <imports|expenses> <rounds> [writeIntervalMs]
// Restorability is judged by the product's own isolated rehearsal.
import { BASE, createClient, freshAdmin, backup, jobOn, sleep, log, A, fs, path, HOST_DIR } from './lib.mjs';

const mode = process.argv[2] ?? 'imports';
const rounds = Number(process.argv[3] ?? 6);
const interval = Number(process.argv[4] ?? 500);
const admin = await freshAdmin().catch(async () => { throw new Error('needs an empty stack'); });
const cats = (await admin.get('/categories/flat')).json;
const expense = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const account = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00' })).json.id;
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 100 } });

let n = 0;
const writeOnce = async () => {
  const i = ++n;
  if (mode === 'expenses') {
    return admin.post('/transactions/expense', { accountId: account, categoryId: expense, amount: '1.01', currency: 'EUR', date: '2026-10-05', description: `Escrita ${i}` });
  }
  const csv = `Data;Descricao;Montante\n15-10-2026;LINHA SINTETICA ${Date.now()}-${i};-${(i % 90) + 1},00`;
  return admin.post('/imports', { accountId: account, filename: `e${i}.csv`, content: csv, mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
};
for (let i = 0; i < 5; i++) await writeOnce();

const results = [];
for (let round = 1; round <= rounds; round++) {
  let stop = false;
  let accepted = 0;
  const writer = (async () => {
    while (!stop) {
      const r = await writeOnce().catch(() => ({ status: 0 }));
      if (r.status >= 200 && r.status < 300) accepted++;
      await sleep(interval);
    }
  })();
  const job = await backup(admin);
  stop = true;
  await writer;
  const rehearsal = job.status === 'succeeded' ? await jobOn(admin, job.name, 'rehearse') : null;
  let why = '';
  if (rehearsal && rehearsal.status !== 'succeeded') {
    const jl = (await admin.get(`/backup/jobs/${rehearsal.id}`)).json.log;
    why = jl.split('\n').filter((l) => /FALHA|MISMATCH|conferidos|^\S+ [-+](users|transactions|postings|import_batches|file_objects|financial_accounts)/.test(l)).slice(0, 6).map((l) => l.replace(/^\S+ /, '')).join(' | ');
  }
  results.push({ round, writesAcceptedMeanwhile: accepted, backup: job.status, name: job.name, rehearsal: rehearsal?.status ?? '-', why });
  log(results.at(-1));
  await sleep(1100);
}
const reportedOk = results.filter((r) => r.backup === 'succeeded');
const unrestorable = reportedOk.filter((r) => r.rehearsal !== 'succeeded');
log(`mode=${mode} interval=${interval}ms: ${reportedOk.length}/${rounds} reported successful; ${unrestorable.length}/${reportedOk.length} of those NOT restorable; ${results.length - reportedOk.length} backups failed outright`);
fs.writeFileSync(path.join(A, 'evidence', `s1-${mode}-${process.env.COMPOSE_PROJECT_NAME}-${interval}ms.json`), JSON.stringify(results, null, 2));
process.exit(unrestorable.length ? 1 : 0);
