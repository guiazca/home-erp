// Sets with a FUTURE timestamp (server clock that was ahead, or a copied folder) count for
// retention without being looked at: are new good backups deleted right after "succeeded"?
import { freshAdmin, backup, listBackups, agentSh, sleep, log, fs, path, HOST_DIR, A } from './lib.mjs';
const admin = await freshAdmin();
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 2 } });
const base = []; for (let i = 0; i < 2; i++) { base.push((await backup(admin)).name); await sleep(1100); }
for (const n of ['home-erp-20991231T000001Z', 'home-erp-20991231T000002Z']) agentSh(`mkdir /backups/default/${n}`);
const j = await backup(admin);
const res = { reported: j.status, name: j.name, stillExists: fs.existsSync(path.join(HOST_DIR, j.name ?? 'x')), olderGoodSurviving: base.filter((n) => fs.existsSync(path.join(HOST_DIR, n))).length, left: (await listBackups(admin)).map((b) => `${b.name} complete=${b.complete}`) };
log(res);
log((await admin.get(`/backup/jobs/${j.id}`)).json.log.split('\n').filter((l) => /retenção|apagar|concluído/.test(l)).map((l) => l.slice(25)).join('\n'));
fs.writeFileSync(path.join(A, 'evidence', 'BKP-retention-future.json'), JSON.stringify(res, null, 2));
const defect = res.reported === 'succeeded' && !res.stillExists;
log(defect ? 'DEFECT PRESENT: the backup reported as succeeded was deleted by its own retention step' : 'defect absent');
process.exit(defect ? 1 : 0);
