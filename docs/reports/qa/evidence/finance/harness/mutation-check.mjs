// Sensitivity check of the reconciliation: inject ONE tiny error in the oracle and expect it to be noticed.
// node mutation-check.mjs <state.json> <outdir> <base>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { reviver, replacer } from './lib/oracle.mjs';
const [, , statePath, out, base] = process.argv;
mkdirSync(out, { recursive: true });
const baseline = new Set(['api.list.transfer-with-fee-cross.amount+currency', 'api.list.transfer-with-fee.amount+currency', 'api.monthly.expensesByPerson', 'api.monthly-person.expensesByPerson', 'csv.simple.transfer']);
const mutations = {
  'one micro-unit on one expense (2023)': (s) => { const t = new Map(s.households[0].book.txs); const x = [...t.values()].find((v) => v.kind === 'EXPENSE' && !v.plan && !v.cancelled && !v.statement && v.date.startsWith('2023') && v.lines.length === 1); x.lines[0].amt -= 1n; x.cat.amt += 1n; },
  'one expense moved from last day of a month to the next day': (s) => { const x = s.households[0].book.txs.map((e) => e[1]).find((v) => v.kind === 'EXPENSE' && !v.statement && !v.cancelled && v.date === '2024-01-31'); x.date = '2024-02-01'; },
  'one active refund link forgotten': (s) => { s.households[0].book.links.find((l) => l.active).active = false; },
  'one manual FX rate forgotten': (s) => { s.households[0].book.rates.splice(5, 1); },
};
for (const [name, mutate] of Object.entries(mutations)) {
  const s = JSON.parse(readFileSync(statePath, 'utf8'), reviver);
  s.households = s.households.slice(0, 1);
  mutate(s);
  writeFileSync(`${out}/state.json`, JSON.stringify(s, replacer));
  execFileSync('node', [new URL('./reconcile.mjs', import.meta.url).pathname, '--base', base, '--state', `${out}/state.json`, '--out', `${out}/rec.json`], { stdio: 'ignore' });
  const failed = Object.keys(JSON.parse(readFileSync(`${out}/rec.json`, 'utf8')).failedChecks).filter((k) => !baseline.has(k));
  console.log(`${failed.length ? 'DETECTED ' : 'MISSED   '} ${name}: ${failed.length} extra failed checks, e.g. ${failed.slice(0, 4).join(', ')}`);
}
