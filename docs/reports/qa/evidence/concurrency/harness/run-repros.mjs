// Runs each reproduction against a FRESH database (cloned from the migrated, empty "repro_tpl") and its own API on <port>.
// usage: node run-repros.mjs <port> CON-001 CON-002 ...
import { spawnSync } from 'node:child_process';
import { startApi, ROOT } from './apiproc.mjs';
const [port, ...ids] = process.argv.slice(2);
const psql = (q) => { const r = spawnSync('docker', ['exec', 'home-erp-qa-concurrency-pg', 'psql', '-U', 'qa', '-d', 'qa', '-qc', q], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
for (const id of ids) {
  psql('drop database if exists repro with (force)'); psql('create database repro template repro_tpl');
  const api = await startApi({ port: Number(port), db: 'repro', log: `api-repro.log` });
  const r = spawnSync('node', [`${ROOT}repro/${id}.mjs`, api.base], { encoding: 'utf8', env: { PATH: process.env.PATH, QA_PG: 'home-erp-qa-concurrency-pg', QA_DB: 'repro' }, timeout: 600000 });
  console.log(`=== ${id} exit=${r.status}\n${(r.stdout + r.stderr).trim().slice(0, 2500)}`);
  await api.kill();
}
