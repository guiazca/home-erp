// Static server for apps/web/dist + /api proxy with on-demand faults. Loopback only.
// Every response closes its connection: otherwise Chrome may silently resend a request
// whose reused socket was cut, and that would look like an application duplicate.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';

const DIST = '<repo>/apps/web/dist';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };

export async function startProxy(apiBase, port = Number(process.env.WEB_PORT ?? 3382)) {
  const api = new URL(apiBase.replace(/\/api\/v1\/?$/, ''));
  const log = [];
  const rules = [];
  const server = http.createServer(async (req, res) => {
    res.setHeader('Connection', 'close');
    if (!req.url.startsWith('/api/') && !req.url.startsWith('/health/')) {
      const path = normalize(new URL(req.url, 'http://x').pathname);
      let file = join(DIST, path);
      let body;
      try {
        if (path === '/' || !extname(path)) throw new Error('spa');
        body = await readFile(file);
      } catch {
        file = join(DIST, 'index.html');
        body = await readFile(file);
      }
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      return res.end(body);
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const entry = { n: log.length + 1, method: req.method, url: req.url, body: sanitize(body.toString()), upstream: null, fault: null };
    log.push(entry);
    const rule = rules.find((r) => r.times > 0 && r.method === req.method && r.path.test(req.url));
    if (rule) { rule.times -= 1; entry.fault = rule.mode; }

    const answer = (status, type, text) => { res.writeHead(status, { 'Content-Type': type }); res.end(text); };
    const fail = () => {
      if (rule.mode.startsWith('cut')) return req.socket.destroy();
      if (rule.mode.startsWith('html504')) return answer(504, 'text/html', '<html><head><title>504 Gateway Time-out</title></head><body><center><h1>504 Gateway Time-out</h1></center><hr><center>nginx</center></body></html>');
      return answer(500, 'application/problem+json', JSON.stringify({ type: 'about:blank', title: 'Internal Server Error', status: 500, detail: 'Falha sintética de leitura (QA).' }));
    };
    // "-before": the API never sees the request. "-after": the API does all its work first.
    // "-early": like a gateway time-out, the client gets the error while the API keeps working.
    const early = rule?.mode.endsWith('-early');
    if (early) setTimeout(fail, rule.delayMs);
    else if (rule && !rule.mode.endsWith('-after')) return fail();

    const up = http.request(
      { host: api.hostname, port: api.port, method: req.method, path: req.url, headers: { ...req.headers, connection: 'close' } },
      (r) => {
        const out = [];
        r.on('data', (c) => out.push(c));
        r.on('end', async () => {
          entry.upstream = r.statusCode;
          const text = Buffer.concat(out);
          if (req.method !== 'GET') entry.response = sanitize(text.toString()).slice(0, 600);
          if (early) return;
          if (rule) {
            if (rule.delayMs) await new Promise((ok) => setTimeout(ok, rule.delayMs));
            return fail();
          }
          const headers = { ...r.headers, connection: 'close' };
          res.writeHead(r.statusCode, headers);
          res.end(text);
        });
      },
    );
    up.on('error', () => !res.headersSent && answer(502, 'text/plain', 'bad gateway'));
    up.end(body);
  });
  await new Promise((ok, ko) => { server.once('error', ko); server.listen(port, '127.0.0.1', ok); });
  return {
    url: `http://127.0.0.1:${port}`,
    log,
    /** mode: cut-before | cut-after | html504-before | html504-after | 500-before */
    fault: (method, path, mode, { times = 1, delayMs = 0 } = {}) => { const r = { method, path, mode, times, delayMs }; rules.push(r); return r; },
    clearFaults: () => { rules.length = 0; },
    mutations: (since = 0) => log.slice(since).filter((e) => e.method !== 'GET'),
    close: () => { server.closeAllConnections(); return new Promise((ok) => server.close(ok)); },
  };
}

function sanitize(text) {
  return text.replace(/("(?:password|currentPassword|newPassword|token)"\s*:\s*)"[^"]*"/g, '$1"***"');
}
