// Consolidates the evidence JSON files into compact tables (read only).
import { readFileSync, writeFileSync } from 'node:fs';
const J = (f) => JSON.parse(readFileSync(`evidence/${f}`, 'utf8'));
const dbs = ['perf_100', 'perf_1000', 'perf_10000', 'perf_50000'];
const reads = dbs.map((d) => J(`reads-${d}.json`).results);
let md = 'endpoint | ' + ['100', '1k', '10k', '50k'].map((s) => `${s} p50/p95/p99/max`).join(' | ') + ' | err50k | q/req 100>50k | db ms 50k | KB 50k\n';
for (const [i, r] of reads[3].entries()) {
  const cells = reads.map((x) => { const e = x.find((y) => y.name === r.name); return e ? `${e.p50}/${e.p95}/${e.p99}/${e.max}${e.n !== 50 ? ` (n=${e.n})` : ''}` : '-'; });
  md += `${r.name} | ${cells.join(' | ')} | ${r.errors} | ${reads[0][i].queries}>${r.queries} | ${r.dbMs} | ${Math.round(r.bytes / 102.4) / 10}\n`;
}
writeFileSync('evidence/table-reads.md', md);
console.log('endpoints', reads[3].length, 'samples', reads.flat().reduce((a, r) => a + r.n, 0), 'errors', dbs.map((d, i) => `${d}:${reads[i].reduce((a, r) => a + r.errors, 0)}`).join(' '));
const writes = dbs.map((d) => J(`writes-${d}.json`).results);
let w = 'write | ' + ['100', '1k', '10k', '50k'].map((s) => `${s} p50/p95/p99/max`).join(' | ') + ' | ok | q/req 50k | db ms 50k\n';
for (const r of writes[3]) w += `${r.name} | ${writes.map((x) => { const e = x.find((y) => y.name === r.name); return `${e.p50}/${e.p95}/${e.p99}/${e.max}`; }).join(' | ')} | ${writes.map((x) => { const e = x.find((y) => y.name === r.name); return `${e.n}/${e.attempts}`; }).join(',')} | ${r.queries} | ${r.dbMs}\n`;
writeFileSync('evidence/table-writes.md', w); console.log(w);
const med = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };
let im = 'target | dataset | lines | n | preview s med [min-max] | confirm s med [min-max] | confirm>60s | q preview | q confirm | ledger exact\n';
for (const t of ['main', 'cardA']) for (const d of dbs) {
  let j; try { j = J(`import-${d}-${t}.json`); } catch { continue; }
  for (const L of [100, 1000, 5000]) {
    const r = j.results.filter((x) => x.lines === L); if (!r.length) continue;
    const f = (g) => { const v = r.map(g); const s = (x) => Math.round(x / 100) / 10; return `${s(med(v))} [${s(Math.min(...v))}-${s(Math.max(...v))}]`; };
    im += `${t} | ${d} | ${L} | ${r.length} | ${f((x) => x.preview.ms)} | ${f((x) => x.confirm.ms)} | ${r.filter((x) => x.confirm.ms > 60000).length}/${r.length} | ${r[0].preview.queries} | ${r[0].confirm.queries} | ${r.every((x) => x.ledger.exact && x.ledger.unbalanced === 0 && x.confirm.imported === L)}\n`;
  }
}
writeFileSync('evidence/table-imports.md', im); console.log(im);
const host = readFileSync('evidence/host.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const over = host.filter((h) => h.foreignCpu > 220);
console.log('host snapshots', host.length, 'first', host[0].at, 'last', host.at(-1).at, 'foreignCpu median', med(host.map((h) => h.foreignCpu)), 'max', Math.max(...host.map((h) => h.foreignCpu)), 'over220', over.length, 'minMemFree', Math.min(...host.map((h) => parseInt(h.memFree))), 'load1 min/max', Math.min(...host.map((h) => parseFloat(h.load.split(' ')[1]))), Math.max(...host.map((h) => parseFloat(h.load.split(' ')[1]))));
console.log('over220:', over.map((h) => `${h.label} ${h.foreignCpu} ${h.top.slice(0, 2).join(',')}`).join(' ; '));
console.log('swap values', [...new Set(host.map((h) => h.swap.match(/used = ([\d.]+)M/)[1]))].join(' '));
for (const d of dbs) { const m = J(`meta-${d}.json`); const v = J(`verify-${d}.json`); console.log(d, 'seed', m.seed, 'rng', m.rngSeed, 'span', m.spanMonths, 'api', m.createdByApi, 'sql', m.createdBySql, 'trigger', m.apiTriggerRows, 'size', m.dbSize, 'cards', m.cards.map((c) => `${c.key}:${c.transactions}/${c.statements}`).join(' '), 'checks', v.checks.filter((c) => c.ok).length + '/' + v.checks.length, 'accounts', v.accountsChecked, 'statements', v.statementsChecked, 'pages', m.pagesWalk.pages, 'pageWalk p2', m.pagesWalk.firstPagesMs.slice(0, 3).join('/'), 'last', m.pagesWalk.lastPagesMs.at(-1)); }
