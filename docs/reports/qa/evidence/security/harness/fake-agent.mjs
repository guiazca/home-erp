// Fake backup agent: logs every call it receives, so the matrix can prove that
// refused personas never reach it. Loopback only.
import http from 'node:http';
import fs from 'node:fs';
const port = Number(process.argv[2] ?? 3349);
const log = process.argv[3] ?? 'agent-calls.log';
http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      fs.appendFileSync(log, `${req.method} ${req.url}\n`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', ok: true }));
    });
  })
  .listen(port, '127.0.0.1');
