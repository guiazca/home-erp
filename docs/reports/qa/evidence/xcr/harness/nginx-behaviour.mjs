// Runs the reviewed nginx.conf files on a real nginx:1.28-alpine with a stub upstream.
// The only change to each config copy: upstream api:3333 -> host.docker.internal:3372.
// Usage: node nginx-behaviour.mjs <xcr-dir>
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const X = process.argv[2];
const NAME = 'home-erp-qa-xcr-web';
const run = join(X, 'run');
mkdirSync(join(run, 'html/assets'), { recursive: true });
writeFileSync(join(run, 'html/index.html'), '<!doctype html><title>stub-spa</title>\n');
writeFileSync(join(run, 'html/assets/app-abc123.js'), 'console.log(1);\n'.repeat(200));

// One host port per config: Docker Desktop releases a reused published port late.
let PORT = 3371;
const seen = [];
const stub = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const ce = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2)
      if (/^content-encoding$/i.test(req.rawHeaders[i])) ce.push(req.rawHeaders[i + 1]);
    seen.push({ method: req.method, url: req.url, ce, bytes: Buffer.concat(chunks).length, host: req.headers.host });
    res.statusCode = req.url === '/api/v1/sec-001-probe' ? 404 : 200;
    res.setHeader('x-stub', '1');
    res.end('{"stub":true}');
  });
});

const removeContainer = () => spawnSync('docker', ['rm', '-f', NAME], { stdio: 'ignore', timeout: 30_000 });
const hard = setTimeout(() => { removeContainer(); console.error('HARD TIMEOUT'); process.exit(3); }, 240_000);

function startNginx(conf) {
  removeContainer();
  const child = spawn('docker', ['run', '--rm', '--pull', 'never', '--name', NAME, '--memory', '64m', '--cpus', '0.5',
    '-p', `127.0.0.1:${PORT}:8080`,
    '-v', `${conf}:/etc/nginx/conf.d/default.conf:ro`,
    '-v', `${join(X, 'ref-466188a/deploy/security-headers.conf')}:/etc/nginx/security-headers.conf:ro`,
    '-v', `${join(run, 'html')}:/usr/share/nginx/html:ro`,
    'nginx:1.28-alpine', 'timeout', '90', 'nginx', '-g', 'daemon off;']);
  let log = '';
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('nginx not ready\n' + log)), 30_000);
    const on = (d) => { log += d; if (log.includes('start worker process')) { clearTimeout(t); resolve(() => log); } };
    child.stdout.on('data', on);
    child.stderr.on('data', on);
    child.on('exit', (c) => { clearTimeout(t); reject(new Error(`nginx exited ${c}\n${log}`)); });
  });
}

// Raw HTTP/1.1 so that header bytes (empty, tab, duplicates) are exactly what is written here.
function raw(method, path, extraLines = [], body = null) {
  return new Promise((resolve, reject) => {
    const s = net.connect(PORT, '127.0.0.1');
    const out = [];
    s.setTimeout(8000, () => { s.destroy(); reject(new Error(`timeout ${method} ${path}`)); });
    s.on('connect', () => {
      const lines = [`${method} ${path} HTTP/1.1`, `Host: 127.0.0.1:${PORT}`, 'Connection: close', ...extraLines];
      if (body) lines.push(`Content-Length: ${body.length}`);
      s.write(lines.join('\r\n') + '\r\n\r\n');
      if (body) s.write(body);
    });
    s.on('data', (d) => out.push(d));
    s.on('error', reject);
    s.on('close', () => {
      const txt = Buffer.concat(out).toString('latin1');
      const [head] = txt.split('\r\n\r\n');
      resolve({
        status: Number(head.split(' ')[1]),
        nosniff: /x-content-type-options: nosniff/i.test(head),
        csp: /content-security-policy:/i.test(head),
        gzip: /content-encoding: gzip/i.test(head),
        cache: /cache-control: ([^\r\n]+)/i.exec(head)?.[1] ?? null,
      });
    });
  });
}

const json = Buffer.from('{"a":1}');
const gz = gzipSync(json);
const J = 'Content-Type: application/json';

const ordinary = [
  ['GET /healthz', 'GET', '/healthz', [], null],
  ['GET /', 'GET', '/', [], null],
  ['GET spa route', 'GET', '/contas/abc', [], null],
  ['GET asset, Accept-Encoding gzip', 'GET', '/assets/app-abc123.js', ['Accept-Encoding: gzip'], null],
  ['GET api, Accept-Encoding gzip,br', 'GET', '/api/v1/health/ready', ['Accept-Encoding: gzip, br'], null],
  ['HEAD api', 'HEAD', '/api/v1/health/ready', [], null],
  ['POST api JSON', 'POST', '/api/v1/things', [J], json],
  ['PUT api JSON', 'PUT', '/api/v1/things/1', [J], json],
  ['PATCH api JSON', 'PATCH', '/api/v1/things/1', [J], json],
  ['DELETE api', 'DELETE', '/api/v1/things/1', [], null],
  ['POST login JSON (canonical path)', 'POST', '/api/v1/auth/login', [J], json],
  ['POST api 1.5 MiB, no encoding', 'POST', '/api/v1/things', ['Content-Type: text/csv'], Buffer.alloc(1_572_864, 97)],
];

const variants = [
  ['gzip', ['Content-Encoding: gzip']],
  ['deflate', ['Content-Encoding: deflate']],
  ['br', ['Content-Encoding: br']],
  ['zstd', ['Content-Encoding: zstd']],
  ['compress', ['Content-Encoding: compress']],
  ['identity', ['Content-Encoding: identity']],
  ['"0"', ['Content-Encoding: 0']],
  ['"0" with spaces around', ['Content-Encoding:    0   ']],
  ['"00"', ['Content-Encoding: 00']],
  ['"0.0"', ['Content-Encoding: 0.0']],
  ['"false"', ['Content-Encoding: false']],
  ['GZIP, upper-case name', ['CONTENT-ENCODING: GZIP']],
  ['empty', ['Content-Encoding:']],
  ['spaces only', ['Content-Encoding:     ']],
  ['tab only', ['Content-Encoding:\t']],
  ['comma only', ['Content-Encoding: ,']],
  ['dup empty+empty', ['Content-Encoding:', 'Content-Encoding:']],
  ['dup empty+gzip', ['Content-Encoding:', 'Content-Encoding: gzip']],
  ['dup gzip+empty', ['Content-Encoding: gzip', 'Content-Encoding:']],
  ['dup 0+empty', ['Content-Encoding: 0', 'Content-Encoding:']],
  ['dup empty+0', ['Content-Encoding:', 'Content-Encoding: 0']],
  ['dup 0+gzip', ['Content-Encoding: 0', 'Content-Encoding: gzip']],
];

const targets = [
  ['/api/ location', 'POST', '/api/v1/things'],
  ['login location (canonical path)', 'POST', '/api/v1/auth/login'],
  ['/healthz', 'GET', '/healthz'],
  ['/assets/', 'GET', '/assets/app-abc123.js'],
  ['/ (spa)', 'GET', '/'],
];

const configs = {
  'product-new': 'ref-466188a/deploy/nginx.conf',
  'mitigation-new': 'ref-466188a/deploy/mitigations/sec-001-0.3.0/nginx.conf',
  'product-old': 'ref-6843ceb/deploy/nginx.conf',
  'mitigation-old': 'ref-6843ceb/deploy/mitigations/sec-001-0.3.0/nginx.conf',
  'xff-base-no-rule': 'ref-466188a/deploy/mitigations/xff-0.3.0/nginx.conf',
};

const out = {};
try {
  await new Promise((r) => stub.listen(3372, '127.0.0.1', r));
  for (const [label, rel] of Object.entries(configs)) {
    const text = readFileSync(join(X, rel), 'utf8');
    const n = text.split('http://api:3333').length - 1;
    const conf = join(run, `${label}.conf`);
    writeFileSync(conf, text.replaceAll('http://api:3333', 'http://host.docker.internal:3372'));
    chmodSync(conf, 0o644);
    PORT = { 'product-new': 3371, 'mitigation-new': 3373, 'product-old': 3374, 'mitigation-old': 3375, 'xff-base-no-rule': 3376 }[label];
    const getLog = await startNginx(conf);
    const rec = { rewrittenUpstreams: n, nginxVersion: /nginx\/[\d.]+/.exec(getLog())?.[0], ordinary: [], variants: {} };
    const probe = async (m, p, lines, body) => {
      const before = seen.length;
      const r = await raw(m, p, lines, body);
      const hit = seen.length > before ? seen.at(-1) : null;
      return { ...r, upstream: hit ? { ce: hit.ce, bytes: hit.bytes } : null };
    };
    for (const [name, m, p, lines, body] of ordinary) rec.ordinary.push({ name, ...(await probe(m, p, lines, body)) });
    for (const [vname, lines] of variants) {
      rec.variants[vname] = {};
      for (const [tname, m, p] of targets) {
        const isPost = m === 'POST';
        rec.variants[vname][tname] = await probe(m, p, isPost ? [J, ...lines] : lines, isPost ? (vname === 'gzip' ? gz : json) : null);
      }
    }
    rec.verify = await new Promise((resolve) => {
      const c = spawn('timeout', ['40', 'bash', join(X, 'ref-466188a/deploy/mitigations/sec-001-0.3.0/verify.sh'), `http://127.0.0.1:${PORT}`]);
      let o = '';
      c.stdout.on('data', (d) => (o += d));
      c.stderr.on('data', (d) => (o += d));
      c.on('close', (code) => resolve({ exit: code, out: o.trim() }));
    });
    out[label] = rec;
    removeContainer();
  }
} finally {
  removeContainer();
  stub.close();
  clearTimeout(hard);
  writeFileSync(join(X, 'evidence/nginx-behaviour.json'), JSON.stringify(out, null, 1));
}
const cell = (r) => `${r.status}${r.upstream ? ' ->api ce=' + JSON.stringify(r.upstream.ce) : ''}`;
for (const [label, rec] of Object.entries(out)) {
  console.log(`\n=== ${label} (${rec.nginxVersion}, upstreams rewritten: ${rec.rewrittenUpstreams}) verify.sh exit ${rec.verify.exit}: ${rec.verify.out.replaceAll('\n', ' / ')}`);
  console.log(' ordinary: ' + rec.ordinary.map((o) => `${o.name}=${o.status}${o.upstream ? '(api,' + o.upstream.bytes + 'B)' : ''}${o.gzip ? ' gz' : ''}${o.nosniff && o.csp ? '' : ' NOHDRS'}`).join('; '));
  for (const [v, t] of Object.entries(rec.variants)) console.log(` ${v.padEnd(24)} | ` + Object.values(t).map(cell).join(' | '));
}
