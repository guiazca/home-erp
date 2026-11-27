// Web timing: apps/web/dist behind our own static proxy (loopback), one headless Chrome through the
// offline driver. usage: node web.mjs <db> [loads=10]
// The proxy injects a probe into index.html: long tasks, and the instant the page's content exists
// (stamped after two animation frames, i.e. after it could be painted).
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import * as C from './lib/common.mjs';
import { openBrowser } from '../../lib/browser-offline.mjs';

const DB = process.argv[2];
const LOADS = Number(process.argv[3] ?? 10);
const PORT = 3356;
const ROOT = `${C.REPO}/apps/web/dist`;
process.env.TMPDIR = `${C.DIR}/tmp`; // the browser profile stays inside our folder

const PAGES = [
  { name: 'dashboard', path: '/', ready: `document.querySelector('h1')?.textContent === 'Dashboard'` },
  { name: 'transactions', path: '/transacoes', ready: `document.querySelectorAll('table tbody tr').length > 0` },
  { name: 'calendar', path: '/calendario', ready: `document.querySelector('h1') && !document.body.textContent.includes('A carregar')` },
  { name: 'annualReport', path: '/relatorio-anual', ready: `document.querySelectorAll('table tbody tr').length > 0` },
];

let currentReady = 'false';
const apiLog = [];
const probe = () => `<script>(()=>{const p=window.__perf={lt:[],usable:0};
new PerformanceObserver(l=>{for(const e of l.getEntries())p.lt.push([e.startTime,e.duration])}).observe({type:'longtask',buffered:true});
const test=()=>{try{return Boolean(${currentReady})}catch{return false}};let armed=false;
const o=new MutationObserver(()=>{if(!armed&&test()){armed=true;o.disconnect();requestAnimationFrame(()=>requestAnimationFrame(()=>{p.usable=performance.now()}))}});
o.observe(document,{subtree:true,childList:true,characterData:true});})()</script>`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    const t = Date.now();
    const up = http.request({ host: '127.0.0.1', port: C.API_PORT, method: req.method, path: req.url, headers: req.headers }, (r) => {
      let bytes = 0;
      res.writeHead(r.statusCode, r.headers);
      r.on('data', (c) => { bytes += c.length; res.write(c); });
      r.on('end', () => { res.end(); apiLog.push({ path: req.url, status: r.statusCode, bytes, ms: Date.now() - t }); });
    });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
    return;
  }
  let file = join(ROOT, normalize(req.url.split('?')[0]));
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, 'index.html');
  let body = readFileSync(file);
  if (file.endsWith('index.html')) body = Buffer.from(body.toString('utf8').replace('<head>', `<head>${probe()}`));
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': req.url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  res.end(body);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const srv = C.startApi(DB, { tag: `web-${DB}` });
let browser;
const out = { db: DB, loads: LOADS, pages: [] };
try {
  await srv.ready;
  const base = `http://127.0.0.1:${PORT}`;
  browser = await openBrowser({ width: 1280, height: 900, artifacts: `${C.DIR}/evidence/web` });
  currentReady = `document.querySelector('h1')?.textContent === 'Dashboard'`;
  await browser.goto(`${base}/`);
  await browser.fill('Email', C.ADMIN);
  await browser.fill('Palavra-passe', C.PASSWORD);
  await browser.submit('Palavra-passe');
  await browser.waitFor(`document.querySelector('h1')?.textContent === 'Dashboard'`, 'dashboard after login');

  for (const page of PAGES) {
    currentReady = page.ready;
    const before = C.host(`web ${DB} ${page.name} before`, [srv.pid]);
    const samples = [];
    for (let i = 0; i < LOADS + 1; i++) {
      apiLog.length = 0;
      await browser.goto(`${base}${page.path}`);
      await browser.waitFor('window.__perf && window.__perf.usable > 0', `${page.name} usable`);
      // Settled: no long task and no new resource for one second.
      await browser.waitFor(`(() => { const last = Math.max(0, ...window.__perf.lt.map(([s, d]) => s + d), ...performance.getEntriesByType('resource').map((e) => e.responseEnd)); return performance.now() - last > 1000 })()`, `${page.name} settled`);
      const m = await browser.evaluate(`(() => { const p = window.__perf; const nav = performance.getEntriesByType('navigation')[0]; return {
        usable: p.usable, domContentLoaded: nav.domContentLoadedEventEnd, longTasks: p.lt.length, longTaskTotal: p.lt.reduce((a, [, d]) => a + d, 0), longTaskMax: Math.max(0, ...p.lt.map(([, d]) => d)),
        blocking: p.lt.reduce((a, [, d]) => a + Math.max(0, d - 50), 0), nodes: document.getElementsByTagName('*').length, options: document.getElementsByTagName('option').length, rows: document.querySelectorAll('table tbody tr').length,
        heapMb: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576), pageHeight: document.documentElement.scrollHeight } })()`);
      m.apiRequests = apiLog.length; m.apiBytes = apiLog.reduce((a, r) => a + r.bytes, 0); m.apiErrors = apiLog.filter((r) => r.status >= 400).length;
      if (i === 0) m.api = apiLog.map((r) => `${r.status} ${r.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')} ${r.bytes}B ${r.ms}ms`);
      samples.push(m);
    }
    const first = samples.shift(); // warm-up load, reported apart
    const entry = { page: page.name, first, usable: C.summary(samples.map((s) => s.usable)), longTaskMax: C.summary(samples.map((s) => s.longTaskMax)), longTaskTotal: C.summary(samples.map((s) => s.longTaskTotal)), blocking: C.summary(samples.map((s) => s.blocking)), longTasks: C.summary(samples.map((s) => s.longTasks)), nodes: samples.at(-1).nodes, options: samples.at(-1).options, rows: samples.at(-1).rows, heapMb: samples.at(-1).heapMb, pageHeight: samples.at(-1).pageHeight, apiRequests: samples.at(-1).apiRequests, apiBytes: samples.at(-1).apiBytes, apiErrors: samples.reduce((a, s) => a + s.apiErrors, 0) };
    if (page.name === 'transactions') {
      entry.visibleDates = await browser.evaluate(`(() => { const d = [...document.querySelectorAll('table tbody tr td:first-child')].map((e) => e.textContent.trim()); return { first: d.slice(0, 3), last: d.slice(-3), count: d.length } })()`);
      entry.paginationControls = await browser.evaluate(`[...document.querySelectorAll('button,a')].map((e) => e.textContent.trim()).filter((t) => /mais|seguinte|próxim|anterior|página/i.test(t))`);
      entry.filterControls = await browser.evaluate(`[...document.querySelectorAll('main input, main select')].filter((e) => !e.closest('table')).map((e) => e.getAttribute('aria-label') || e.placeholder || e.type)`);
      await browser.shot(`transactions-${DB}.png`);
      // Typing in the search box, one character at a time: requests sent and long tasks.
      apiLog.length = 0;
      const typing = await browser.evaluate(`(async () => { const el = [...document.querySelectorAll('main input')].find((e) => !e.closest('table')); if (!el) return null;
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; const n0 = window.__perf.lt.length; const keys = [];
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        for (let i = 1; i <= 'Supermercado'.length; i++) { const t = performance.now(); set.call(el, 'Supermercado'.slice(0, i)); el.dispatchEvent(new Event('input', { bubbles: true })); await frame(); keys.push(performance.now() - t); }
        return { keyToFrameMs: keys.map((k) => Math.round(k)), longTasksDuring: window.__perf.lt.length - n0 } })()`);
      await browser.waitFor(`(() => { const last = Math.max(0, ...performance.getEntriesByType('resource').map((e) => e.responseEnd), ...window.__perf.lt.map(([s, d]) => s + d)); return performance.now() - last > 1500 })()`, 'typing settled');
      entry.typing = { ...typing, requestsSent: apiLog.filter((r) => r.path.includes('/transactions?')).length, bytes: apiLog.reduce((a, r) => a + r.bytes, 0), longTasksAfter: await browser.evaluate('({ n: window.__perf.lt.length, max: Math.round(Math.max(0, ...window.__perf.lt.map(([, d]) => d))) })') };
    }
    const after = C.host(`web ${DB} ${page.name} after`, [srv.pid]);
    entry.foreignCpu = [before.foreignCpu, after.foreignCpu];
    out.pages.push(entry);
    C.saveJson(`web-${DB}.json`, out);
    console.log(`${page.name.padEnd(13)} usable p50=${entry.usable.p50} p95=${entry.usable.p95} max=${entry.usable.max} (1st ${Math.round(first.usable)}) longTaskMax p50=${entry.longTaskMax.p50} max=${entry.longTaskMax.max} blocking p50=${entry.blocking.p50} nodes=${entry.nodes} options=${entry.options} rows=${entry.rows} heap=${entry.heapMb}MB apiReq=${entry.apiRequests} apiKB=${Math.round(entry.apiBytes / 1024)} apiErr=${entry.apiErrors} noise=${Math.max(...entry.foreignCpu)}`);
    if (entry.visibleDates) console.log('  visible dates', JSON.stringify(entry.visibleDates), 'pagination', JSON.stringify(entry.paginationControls), 'filters', JSON.stringify(entry.filterControls), '\n  typing', JSON.stringify(entry.typing));
  }
  out.browserProblems = [...new Set(browser.problems)].slice(0, 20);
  const asset = (f) => { const b = readFileSync(f); return { bytes: b.length, gzip: gzipSync(b).length }; };
  const index = readFileSync(`${ROOT}/index.html`, 'utf8');
  out.assets = Object.fromEntries([...index.matchAll(/\/(assets\/[^"]+)/g)].map((m) => [m[1], asset(`${ROOT}/${m[1]}`)]));
  C.saveJson(`web-${DB}.json`, out);
  console.log('problems', JSON.stringify(out.browserProblems), 'assets', JSON.stringify(out.assets));
} finally {
  if (browser) await browser.close();
  await srv.stop();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
