// The import screen behind the production nginx configuration (only the upstream host name changes):
// preview render cost for 100/1000/5000 lines, then what the person sees when confirm outlives
// proxy_read_timeout (60 s). usage: node nginx-import.mjs <db> [renderSizes=100,1000,5000] [confirmLines=5000]
// Uses our own throwaway nginx container (home-erp-qa-perf-nginx), removed in the finally block.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import * as C from './lib/common.mjs';
import * as I from './lib/import.mjs';
import { openBrowser } from '../../lib/browser-offline.mjs';

const DB = process.argv[2];
const RENDER = (process.argv[3] ?? '100,1000,5000').split(',').map(Number).filter(Boolean);
const CONFIRM = Number(process.argv[4] ?? 5000);
const W = `${DB}_n`;
const NAME = 'home-erp-qa-perf-nginx';
const PORT = 3357;
const BASE = `http://127.0.0.1:${PORT}`;
const DIRN = `${C.DIR}/nginx`;
const meta = C.loadJson(`meta-${DB}.json`);
process.env.TMPDIR = `${C.DIR}/tmp`;

mkdirSync(DIRN, { recursive: true });
const conf = readFileSync(`${C.REPO}/deploy/nginx.conf`, 'utf8');
const patched = conf.replace('proxy_pass http://api:3333;', `proxy_pass http://host.docker.internal:${C.API_PORT};`);
if (patched === conf) throw new Error('upstream line not found in deploy/nginx.conf');
writeFileSync(`${DIRN}/default.conf`, patched);
cpSync(`${C.REPO}/deploy/security-headers.conf`, `${DIRN}/security-headers.conf`);
cpSync(`${C.REPO}/apps/web/dist`, `${DIRN}/html`, { recursive: true });

I.cloneDb(DB, W);
const srv = C.startApi(W, { tag: `nginx-${DB}` });
const apiLines = [];
srv.proc.stdout.on('data', (c) => apiLines.push(...String(c).split('\n').filter((l) => l.includes('/confirm'))));
let confirmWaiters = [];
srv.proc.stdout.on('data', () => { for (const w of [...confirmWaiters]) w(); });
const waitConfirms = (n) => new Promise((resolve) => { const check = () => { if (apiLines.filter((l) => l.includes('"msg":"request"')).length >= n) { confirmWaiters = confirmWaiters.filter((x) => x !== check); resolve(true); } }; confirmWaiters.push(check); check(); });
let browser; let logs;
let started = false;
const out = C.loadJson(`nginx-import-${DB}.json`) ?? { db: DB, render: [], confirm: null };
try {
  await srv.ready;
  execFileSync('docker', ['run', '-d', '--name', NAME, '--label', 'home-erp-qa=1', '-p', `127.0.0.1:${PORT}:8080`,
    '-v', `${DIRN}/default.conf:/etc/nginx/conf.d/default.conf:ro`, '-v', `${DIRN}/security-headers.conf:/etc/nginx/security-headers.conf:ro`,
    '-v', `${DIRN}/html:/usr/share/nginx/html:ro`, 'nginx:1.28-alpine'], { stdio: 'ignore' });
  started = true;
  // readiness and access log come from the container's own log stream
  const nginxLog = [];
  let nginxReady;
  const ready = new Promise((r) => { nginxReady = r; });
  logs = spawn('docker', ['logs', '-f', NAME]);
  for (const s of [logs.stdout, logs.stderr]) s.on('data', (c) => { const t = String(c); nginxLog.push(...t.split('\n').filter(Boolean)); if (t.includes('start worker process')) nginxReady(); });
  await ready;

  const api = C.client(BASE);
  await C.login(api);
  // a rule that matches every synthetic line, so the screen pre-selects them all
  await C.must(api.post('/categorization/rules', { pattern: 'Compra importada', matchType: 'CONTAINS', categoryId: meta.expCats[4] }), 'rule');

  browser = await openBrowser({ width: 1280, height: 900, artifacts: `${C.DIR}/evidence/web` });
  // The driver's waitFor reads document.body.innerText when it times out, which on a page with hundreds of
  // thousands of nodes keeps the main thread busy. So each slice ends by itself before that can happen.
  const longWait = async (expr, label, seconds) => {
    const t0 = performance.now(); let busy = 0;
    while (performance.now() - t0 < seconds * 1000) {
      try {
        await browser.evaluate('window.__slice = performance.now()');
        await browser.waitFor(`(${expr}) || performance.now() - window.__slice > 8000`, label);
        if (await browser.evaluate(`Boolean(${expr})`)) return { unresponsiveSlices: busy };
      } catch (e) { busy++; if (!/DevTools sem resposta/.test(String(e.message))) throw e; }
    }
    throw new Error(`gave up after ${seconds} s: ${label} (page unresponsive in ${busy} slices)`);
  };
  await browser.goto(`${BASE}/`);
  await browser.fill('Email', C.ADMIN);
  await browser.fill('Palavra-passe', C.PASSWORD);
  await browser.submit('Palavra-passe');
  await browser.waitFor(`document.querySelector('h1')?.textContent === 'Dashboard'`, 'dashboard');

  const toPreview = async (lines, seed) => {
    await browser.goto(`${BASE}/importar`);
    await browser.waitFor(`[...(document.querySelector('#imp-account')?.options ?? [])].some((o) => o.text.startsWith('Conta Principal'))`, 'accounts');
    const { content, sum } = I.csv(lines, seed, meta.today);
    await browser.evaluate(`(() => { const s = document.querySelector('#imp-account'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, [...s.options].find((o) => o.text.startsWith('Conta Principal')).value); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await browser.waitFor(`!document.querySelector('#imp-file').disabled`, 'file enabled');
    await browser.evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(content)}], 'qa-${lines}.csv', { type: 'text/csv' })); const f = document.querySelector('#imp-file'); f.files = dt.files; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await browser.waitFor(`document.querySelector('#map-dateformat')`, 'mapping step');
    // the screen starts in "separate debit and credit columns": the synthetic file has one signed column
    await browser.evaluate(`[...document.querySelectorAll('input[name=amountMode]')].at(-1).click()`);
    await browser.waitFor(`document.querySelector('#map-amount')`, 'single amount column');
    await browser.evaluate(`(() => { const set = (id, v) => { const s = document.querySelector(id); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, v); s.dispatchEvent(new Event('change', { bubbles: true })); }; set('#map-dateformat', 'ISO'); set('#map-decimal', '.'); })()`);
    await browser.evaluate(`(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration) }).observe({ type: 'longtask' }); window.__t0 = performance.now(); document.querySelector('#map-dateformat').closest('form').requestSubmit(); })()`);
    await longWait(`document.querySelector('[role=alert].alert--error') || document.querySelectorAll('tbody tr').length >= ${lines}`, `preview of ${lines}`, 240);
    await browser.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const m = await browser.evaluate(`(() => { const api = performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/api/v1/imports') && e.startTime >= window.__t0).at(-1);
      return { totalMs: Math.round(performance.now() - window.__t0), apiMs: api ? Math.round(api.duration) : null, rows: document.querySelectorAll('tbody tr').length, errorBanner: document.querySelector('.alert--error')?.textContent ?? null,
      nodes: document.getElementsByTagName('*').length, options: document.getElementsByTagName('option').length, longTaskMaxMs: Math.round(Math.max(0, ...window.__lt)), longTaskTotalMs: Math.round(window.__lt.reduce((a, b) => a + b, 0)), heapMb: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576),
      button: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).find((t) => t.startsWith('Importar ')) ?? null } })()`);
    return { lines, ...m, sum };
  };
  const toggleCost = () => browser.evaluate(`(async () => { const box = document.querySelector('tbody tr input[type=checkbox]'); if (!box) return null; const out = []; for (let i = 0; i < 4; i++) { const t = performance.now(); box.click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); out.push(Math.round(performance.now() - t)); } return out })()`);

  for (const lines of RENDER) {
    const before = C.host(`nginx render ${lines} before`, [srv.pid]);
    try {
      const m = await toPreview(lines, 660000 + lines);
      let toggles = null;
      try { toggles = await toggleCost(); } catch (e) { toggles = `driver gave up: ${String(e.message).slice(0, 100)}`; }
      const after = C.host(`nginx render ${lines} after`, [srv.pid]);
      const row = { ...m, sum: undefined, checkboxToggleToFrameMs: toggles, foreignCpu: [before.foreignCpu, after.foreignCpu] };
      out.render.push(row); console.log(JSON.stringify(row));
    } catch (e) {
      out.render.push({ lines, failed: String(e.message).slice(0, 300) }); console.log(lines, 'FAILED', String(e.message).slice(0, 300));
    }
    C.saveJson(`nginx-import-${DB}.json`, out);
  }

  if (CONFIRM) {
    const records = () => Number(C.one(W, 'select count(*) from imported_records where "isImported"'));
    const m = await toPreview(CONFIRM, 880000 + CONFIRM);
    const sum0 = I.accountSum(W, meta.accounts.main.id);
    const rec0 = records();
    apiLines.length = 0;
    const logStart = nginxLog.length;
    await browser.evaluate(`(() => { window.__t0 = performance.now(); [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Importar ')).click(); })()`);
    out.confirmWait = await longWait(`performance.getEntriesByType('resource').some((e) => e.name.endsWith('/confirm') && e.responseEnd >= window.__t0)`, 'confirm answered to the browser', 400);
    await browser.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const seen = await browser.evaluate(`(() => { const r = performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/confirm')).at(-1); return { afterMs: Math.round(performance.now() - window.__t0), httpStatus: r?.responseStatus ?? null, alerts: [...document.querySelectorAll('[role=alert],[role=status],.alert')].map((e) => e.textContent.trim().slice(0, 200)), buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim() + (b.disabled ? ' (disabled)' : '')).filter((t) => /Importar|Recome/.test(t)), heading: [...document.querySelectorAll('h1,h2')].map((e) => e.textContent) } })()`);
    seen.importedWhenScreenAnswered = records() - rec0;
    await browser.shot(`import-confirm-after-${DB}.png`).catch(() => {});
    console.log('screen after confirm', JSON.stringify(seen));
    await waitConfirms(1); // the API goes on after the proxy gave up: wait for its own request log line
    const finished = { importedWhenApiFinished: records() - rec0, ledgerMoveExact: I.accountSum(W, meta.accounts.main.id) - sum0 === -m.sum, unbalanced: I.unbalanced(W), apiLogLines: apiLines.filter((l) => l.includes('"msg":"request"')).map((l) => l.slice(l.indexOf('{'), l.lastIndexOf('}') + 1)) };
    const screenLater = await browser.evaluate(`({ alerts: [...document.querySelectorAll('[role=alert],.alert')].map((e) => e.textContent.trim().slice(0, 200)), buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((t) => /Importar|Recome/.test(t)) })`);
    out.confirm = { preview: { ...m, sum: undefined }, selected: m.button, seen, finished, screenLater, nginx: nginxLog.slice(logStart).filter((l) => /confirm|timed out/.test(l)).map((l) => l.slice(0, 300)), browserProblems: [...new Set(browser.problems)].slice(0, 12) };
    console.log(JSON.stringify(out.confirm));
    C.saveJson(`nginx-import-${DB}.json`, out);
  }
} finally {
  if (browser) await browser.close().catch((e) => console.log('browser close', e.message));
  if (logs) logs.kill();
  if (started) execFileSync('docker', ['rm', '-f', '-v', NAME], { stdio: 'ignore' });
  await srv.stop();
  I.dropDb(W);
  rmSync(`${DIRN}/html`, { recursive: true, force: true });
}
