// CON-018: when "new expense/income/transfer/installment purchase" gets a non-Problem-Details failure (proxy 502/504 page,
// network error) the form shows NO message; submitting again duplicates. Headless Chrome with a throwaway profile against
// the built web app (apps/web/dist). usage: node CON-018.mjs <apiBase>   (exit 1 = defect present)
import { spawnSync } from 'node:child_process';
const r = spawnSync('node', [new URL('../harness/ui-lost-response.mjs', import.meta.url).pathname, process.argv[2] ?? 'http://127.0.0.1:3348', '1'], { encoding: 'utf8', timeout: 150000, env: { PATH: process.env.PATH, QA_DB: process.env.QA_DB ?? 'repro', QA_PG: process.env.QA_PG ?? 'home-erp-qa-concurrency-pg' } });
const row = r.stdout.split('\n').filter((l) => l.startsWith('{')).map(JSON.parse).find((x) => x.mode === '504');
if (!row) { console.error(`SETUP: ${r.stdout}\n${r.stderr}`); process.exit(2); }
const present = row.first.formOpen && row.first.alerts.length === 0 && row.storedAfterSecondClick > row.first.storedAfterFirstClick;
console.log(`${present ? 'DEFECT PRESENT' : 'defect absent'}: ${JSON.stringify(row)}`);
process.exit(present ? 1 : 0);
