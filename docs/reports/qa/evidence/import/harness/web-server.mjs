// Serves the prebuilt web (apps/web/dist, read only) and proxies /api to the audit API. Loopback only.
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const DIST = '<repo>/apps/web/dist';
const API_PORT = Number(process.env.API_PORT ?? 3343);
const PORT = Number(process.env.WEB_PORT ?? 3353);
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };

createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) {
    const up = request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
    return;
  }
  const path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, path);
  let body;
  try { body = await readFile(file); } catch { file = join(DIST, 'index.html'); body = await readFile(file); }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
}).listen(PORT, '127.0.0.1', () => console.log(`web on http://127.0.0.1:${PORT}`));
