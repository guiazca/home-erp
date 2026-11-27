// Concurrent readers and API memory.
// usage: node concurrency.mjs readers <db> [pagesPerLevel=240] [seed=5150]
//        node concurrency.mjs exports <db>            (1, 3 and 5 simultaneous 5-year exports)
//        node concurrency.mjs memory  <db> [requests=3000] [seed=6160]
// A "reader" opens pages as the web does (the page's requests in parallel), one page after another.
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import * as C from './lib/common.mjs';

const [mode, DB, a3, a4] = process.argv.slice(2);
const meta = C.loadJson(`meta-${DB}.json`);
const SHELL = ['/auth/me', '/inbox/counts', '/instance'];
const PAGES = [
  { name: 'dashboard', weight: 35, calls: [...SHELL, '/dashboard/summary'] },
  { name: 'transactions', weight: 30, calls: [...SHELL, '/accounts', '/categories/flat', '/cards', '/transactions?limit=100'] },
  { name: 'cards', weight: 10, calls: [...SHELL, '/cards', '/accounts', `/cards/${meta.cards[0].id}/statements`] },
  { name: 'calendar', weight: 10, calls: [...SHELL, '/people', '/calendar?from=2026-11-01&to=2026-11-30', '/calendar?from=2025-12-22&to=2027-01-26'] },
  { name: 'report', weight: 10, calls: [...SHELL, '/people', '/reports/monthly?month=2026-11-15', '/reports/balances?month=2026-11-15'] },
  { name: 'budget', weight: 5, calls: [...SHELL, '/budgets/status?month=2026-11-15', '/categories/flat'] },
];
const key = (p) => p.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id') + (p.includes('from=2025') ? ' (400d)' : '');
function pageSequence(n, seed) {
  const rnd = C.mulberry32(seed); const total = PAGES.reduce((a, p) => a + p.weight, 0);
  return Array.from({ length: n }, () => { let r = rnd() * total; return PAGES.find((p) => (r -= p.weight) < 0) ?? PAGES[0]; });
}
const cpu = (pid) => Number(execFileSync('ps', ['-o', '%cpu=', '-p', String(pid)], { encoding: 'utf8' }).trim());

const srv = C.startApi(DB, { tag: `${mode}-${DB}` });
const out = { mode, db: DB };
try {
  await srv.ready;
  const api = C.client();
  await C.login(api);
  for (const p of PAGES) for (const c of p.calls) await api.get(c); // warm-up: every request once

  if (mode === 'readers') {
    const pages = Number(a3 ?? 240); const seed = Number(a4 ?? 5150);
    out.pagesPerLevel = pages; out.seed = seed; out.levels = [];
    for (const readers of [1, 5, 20]) {
      const queue = pageSequence(pages, seed);
      const before = C.host(`readers ${DB} x${readers} before`, [srv.pid]);
      const pageMs = {}; const reqMs = {}; const errors = {}; let requests = 0; let rssMax = C.rssMb(srv.pid); const cpus = [];
      C.statsReset(DB);
      const t0 = performance.now(); let next = 0; let done = 0;
      await Promise.all(Array.from({ length: readers }, async () => {
        while (next < queue.length) {
          const page = queue[next++]; const s = performance.now();
          await Promise.all(page.calls.map(async (c) => {
            const r = await api.get(c); requests++; (reqMs[key(c)] ??= []).push(r.ms);
            if (r.status !== 200) errors[`${r.status} ${key(c)}`] = (errors[`${r.status} ${key(c)}`] ?? 0) + 1;
          }));
          (pageMs[page.name] ??= []).push(performance.now() - s);
          if (++done % 10 === 0) { rssMax = Math.max(rssMax, C.rssMb(srv.pid)); cpus.push(cpu(srv.pid)); }
        }
      }));
      const wall = performance.now() - t0;
      const totals = C.statsTotals(DB);
      const after = C.host(`readers ${DB} x${readers} after`, [srv.pid]);
      const level = { readers, pages, requests, wallS: Math.round(wall / 100) / 10, pagesPerS: Math.round((pages / wall) * 10000) / 10, requestsPerS: Math.round((requests / wall) * 1000), errors, rssMaxMb: rssMax, apiCpuMax: Math.max(...cpus), dbExecS: Math.round(totals.execMs / 100) / 10,
        page: Object.fromEntries(Object.entries(pageMs).map(([k, v]) => [k, C.summary(v)])), allRequests: C.summary(Object.values(reqMs).flat()), request: Object.fromEntries(Object.entries(reqMs).map(([k, v]) => [k, C.summary(v)])), foreignCpu: [before.foreignCpu, after.foreignCpu] };
      out.levels.push(level);
      C.saveJson(`readers-${DB}.json`, out);
      console.log(`${DB} x${readers}: ${level.pagesPerS} pág/s ${level.requestsPerS} req/s erros=${JSON.stringify(errors)} rssMax=${rssMax} apiCpuMax=${level.apiCpuMax} noise=${Math.max(...level.foreignCpu)}`);
      console.log('  ' + Object.entries(level.page).map(([k, v]) => `${k} p50=${v.p50} p95=${v.p95} max=${v.max} (n=${v.n})`).join(' | '));
    }
  }

  if (mode === 'exports') {
    const path = '/reports/export/transactions.json?from=2022-01-01&to=2026-12-31';
    out.levels = [];
    for (const k of [1, 3, 5]) {
      const before = C.host(`exports ${DB} x${k} before`, [srv.pid]);
      let rssMax = C.rssMb(srv.pid); const rss0 = rssMax;
      const probes = []; let running = true;
      const batch = Promise.all(Array.from({ length: k }, () => api.get(path))).finally(() => { running = false; });
      // while the exports run, a second person keeps opening the cheapest request
      while (running) { const r = await api.get('/auth/me'); probes.push(r.ms); rssMax = Math.max(rssMax, C.rssMb(srv.pid)); }
      const answers = await batch;
      rssMax = Math.max(rssMax, C.rssMb(srv.pid));
      const after = C.host(`exports ${DB} x${k} after`, [srv.pid]);
      const level = { parallel: k, statuses: answers.map((r) => r.status), bytes: answers[0].bytes, ms: C.summary(answers.map((r) => r.ms)), cheapRequestMeanwhile: C.summary(probes), rssBeforeMb: rss0, rssMaxMb: rssMax, foreignCpu: [before.foreignCpu, after.foreignCpu], memFree: after.memFree, swap: after.swap };
      out.levels.push(level); C.saveJson(`exports-${DB}.json`, out); console.log(JSON.stringify(level));
      if (rssMax > 2500) { console.log('stopping: API memory above 2.5 GB'); break; }
    }
  }

  if (mode === 'memory') {
    const total = Number(a3 ?? 3000); const seed = Number(a4 ?? 6160);
    const heavy = ['/reports/annual?year=2026', '/reports/balances?month=2026-11-15', '/reports/export/transactions?from=2026-01-01&to=2026-12-31', '/reports/export/transactions.json?from=2022-01-01&to=2026-12-31'];
    out.requests = total; out.seed = seed; out.series = [];
    const rnd = C.mulberry32(seed);
    let queue = pageSequence(total, seed).flatMap((p) => p.calls).slice(0, total);
    queue = queue.map((c, i) => (i % 100 === 99 ? heavy[Math.floor(rnd() * heavy.length)] : c));
    const start = C.rssMb(srv.pid); out.series.push({ at: 0, rssMb: start });
    C.host(`memory ${DB} before`, [srv.pid]);
    const t0 = performance.now(); let errors = 0; let next = 0; let done = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (next < queue.length) { const r = await api.get(queue[next++]); if (r.status !== 200) errors++; if (++done % 100 === 0) out.series.push({ at: done, rssMb: C.rssMb(srv.pid), s: Math.round((performance.now() - t0) / 1000) }); }
    }));
    // then only light requests: does the memory come back?
    const light = [];
    for (let i = 1; i <= 1000; i++) { await api.get('/auth/me'); if (i % 200 === 0) light.push({ afterLight: i, rssMb: C.rssMb(srv.pid) }); }
    out.light = light; out.errors = errors; out.seconds = Math.round((performance.now() - t0) / 1000);
    out.rss = { startMb: start, maxMb: Math.max(...out.series.map((s) => s.rssMb)), endOfLoadMb: out.series.at(-1).rssMb, afterLightMb: light.at(-1).rssMb };
    C.host(`memory ${DB} after`, [srv.pid]);
    C.saveJson(`memory-${DB}.json`, out);
    console.log(JSON.stringify({ db: DB, requests: total, errors, seconds: out.seconds, rss: out.rss }));
    console.log(out.series.filter((_, i) => i % 3 === 0).map((s) => `${s.at}:${s.rssMb}`).join(' '));
  }
} finally {
  await srv.stop();
}
