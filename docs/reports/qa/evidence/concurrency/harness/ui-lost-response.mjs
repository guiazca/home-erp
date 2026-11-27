// Headless Chrome (throwaway profile) against the audited web build: the response of "new expense" is lost (connection cut)
// or replaced by a proxy 502 page AFTER the API committed. What does the person see, and what does a second click do?
// usage: node ui-lost-response.mjs <apiBase>      screenshots go to ../evidence/
import { createServer, request } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { openBrowser } from '<repo>/scripts/e2e/browser.mjs';
import { household, must, uniq, PASSWORD } from './lib.mjs';
import { ROOT } from './apiproc.mjs';
const API = new URL(process.argv[2]); const DIST = '<repo>/apps/web/dist';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
let chaos = null; const upstream = []; const seen = new WeakMap(); const posts = [];
const web = createServer((req, res) => {
  const nth = (seen.get(req.socket) ?? 0) + 1; seen.set(req.socket, nth);
  if (req.method === 'POST' && req.url === '/api/v1/transactions/expense') posts.push({ at: Date.now(), requestNumberOnThisConnection: nth, mode: chaos });
  if (!req.url.startsWith('/api/')) { let f = join(DIST, req.url.split('?')[0]); if (!f.startsWith(DIST) || !existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'index.html'); res.writeHead(200, { 'Content-Type': TYPES[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f)); return; }
  const p = request({ host: API.hostname, port: API.port, path: req.url, method: req.method, headers: req.headers }, (up) => {
    const chunks = []; up.on('data', (c) => chunks.push(c)); up.on('end', () => {
      const hit = chaos && req.method === 'POST' && req.url === '/api/v1/transactions/expense';
      if (req.url === '/api/v1/transactions/expense' && req.method === 'POST') upstream.push(up.statusCode);
      if (!hit) { res.writeHead(up.statusCode, up.headers); res.end(Buffer.concat(chunks)); return; }
      const mode = chaos; chaos = null;
      if (mode === 'cut') req.socket.destroy(); else { res.writeHead(504, { 'Content-Type': 'text/html' }); res.end('<html><body><center><h1>504 Gateway Time-out</h1></center><hr><center>nginx</center></body></html>'); }
    });
  });
  req.pipe(p);
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${web.address().port}`;
const hh = await household(); const A = await hh.account('Conta Sintetica');
mkdirSync(`${ROOT}tmp`, { recursive: true }); process.env.TMPDIR = `${ROOT}tmp`;
const b = await openBrowser({ artifacts: `${ROOT}evidence` });
try {
  await b.goto(url); await b.fill('Email', hh.email); await b.fill('Palavra-passe', PASSWORD); await b.submit('Email'); await b.has('Transações');
  const ROUNDS = Number(process.argv[3] ?? 5);
  for (const mode of Array.from({ length: ROUNDS }, () => ['cut', '504']).flat()) {
    posts.length = 0;
    const d = uniq(`ui-${mode}`);
    await b.goto(`${url}/transacoes`); await b.click('Despesa');
    await b.fill('Valor', '12.34'); await b.fill('Descrição', d); await b.select('Pago com', 'Conta Sintetica');
    await b.evaluate(`(() => { const s = document.querySelector('#e-cat'); const v = s.options[1].value; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s, v); s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    const stored = async () => must(await hh.c.get(`/transactions?search=${encodeURIComponent(d)}`), 'list').items.length;
    const state = () => b.evaluate(`(() => { const f = document.querySelector('#e-desc')?.closest('form'); return f ? { formOpen: true, alerts: [...document.querySelectorAll('[role=alert]')].map((x) => x.innerText.trim()), button: f.querySelector('button[type=submit]').innerText, disabled: f.querySelector('button[type=submit]').disabled, description: f.querySelector('#e-desc').value } : { formOpen: false }; })()`);
    chaos = mode; await b.submit('Valor'); await b.sleep(1500);
    const first = { ...(await state()), storedAfterFirstClick: await stored() };
    await b.shot(`ui-lost-response-${mode}.png`);
    if (first.formOpen) { await b.submit('Valor'); await b.sleep(1500); }
    console.log(JSON.stringify({ mode, first: first.formOpen ? { ...first, description: first.description === d ? '(still filled)' : first.description } : first, storedAfterSecondClick: await stored(), postsReceivedByProxy: posts.map((x) => `conn-request#${x.requestNumberOnThisConnection}${x.mode ? ' (sabotaged)' : ''}`) }));
  }
  console.log('API answered', upstream.join(','));
} finally { await b.close(); web.close(); }
