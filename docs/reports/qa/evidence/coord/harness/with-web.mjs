// Serves the built web app and proxies /api and /health to a local API, then runs one
// command and stops. usage: node with-web.mjs <web dist> <api port> <web port> <cmd...>
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const [dist, apiPort, webPort, cmd, ...args] = process.argv.slice(2);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer(async (req, res) => {
  if (/^\/(api|health)\//.test(req.url)) {
    const up = http.request({ host: '127.0.0.1', port: apiPort, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end(); });
    return req.pipe(up);
  }
  const path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  for (const file of [join(dist, path), join(dist, 'index.html')]) {
    try { const body = await readFile(file); res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }); return res.end(body); } catch { /* try the SPA fallback */ }
  }
  res.writeHead(404); res.end();
});
server.listen(Number(webPort), '127.0.0.1', () => {
  const child = spawn(cmd, args, { stdio: 'inherit', env: process.env });
  const hard = setTimeout(() => { console.error('HARD TIMEOUT'); child.kill(); process.exit(3); }, 200000);
  child.on('exit', (c) => { clearTimeout(hard); server.closeAllConnections(); server.close(() => process.exit(c ?? 1)); });
});
