// Slow stub "api" upstream: delays 250ms then answers. Used to observe nginx
// limit_conn behaviour by concurrency alone, without a real backend.
const http = require('node:http');
http.createServer((req, res) => {
  setTimeout(() => { res.writeHead(200, {'Content-Type':'text/plain'}); res.end('ok ' + req.url); }, 250);
}).listen(3333, '0.0.0.0');
