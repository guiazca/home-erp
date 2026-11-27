// Fake "api" upstream: records the exact bytes nginx forwards. Admin on :3999.
const net = require('node:net');
const http = require('node:http');
let log = [];
net.createServer((s) => {
  const rec = { data: '' };
  log.push(rec);
  let timer;
  s.on('data', (d) => {
    rec.data += d.toString('latin1');
    clearTimeout(timer);
    timer = setTimeout(() => s.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'), 150);
  });
  s.on('error', () => {});
}).listen(3333, '0.0.0.0');
http.createServer((q, r) => { const out = JSON.stringify(log); log = []; r.end(out); }).listen(3999, '0.0.0.0');
