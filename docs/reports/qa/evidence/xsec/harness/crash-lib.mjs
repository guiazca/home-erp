// Seeded raw-socket attack variants against body parsing (SEC-001 re-audit).
// Loopback only. No dependency on any application code.
import net from 'node:net';
import zlib from 'node:zlib';

export const HOST = '127.0.0.1';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CODECS = {
  gzip: (b) => zlib.gzipSync(b),
  deflate: (b) => zlib.deflateSync(b),
  rawdeflate: (b) => zlib.deflateRawSync(b),
  br: (b) => zlib.brotliCompressSync(b),
  zstd: (b) => zlib.zstdCompressSync(b),
};

const bytes = (n, v = 0x41) => Buffer.alloc(n, v);

/**
 * A case: { name, head: string[] (header lines, without framing), method, path, parts: [{data, delay}],
 *           framing: 'cl' | 'chunked' | 'none', clDelta, end: 'wait' | 'fin' | 'rst', linger }
 */
export function send(port, c) {
  return new Promise((resolve) => {
    const sock = net.connect(port, HOST);
    let got = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve((got.match(/HTTP\/1\.[01] \d{3}/g) ?? []).map((s) => s.slice(-3)).join(','));
    };
    sock.setTimeout(6000, finish);
    sock.on('data', (d) => { if (got.length < 20000) got += d.toString('latin1'); });
    sock.on('error', () => undefined);
    sock.on('close', finish);
    sock.on('connect', async () => {
      try {
        if (c.raw) {
          for (const p of c.parts) {
            if (sock.destroyed) break;
            sock.write(p.data);
            if (p.delay) await sleep(p.delay);
          }
        } else {
          const total = c.parts.reduce((n, p) => n + p.data.length, 0);
          const lines = [`${c.method ?? 'POST'} ${c.path ?? '/api/v1/auth/login'} HTTP/${c.http ?? '1.1'}`, 'Host: 127.0.0.1', ...c.head];
          if (c.framing === 'chunked') lines.push('Transfer-Encoding: chunked');
          else if (c.framing !== 'none') lines.push(`Content-Length: ${total + (c.clDelta ?? 0)}`);
          const head = Buffer.from(lines.join('\r\n') + '\r\n\r\n', 'latin1');
          if (c.glueHead && c.parts.length) {
            sock.write(Buffer.concat([head, frame(c, c.parts[0].data)]));
            if (c.parts[0].delay) await sleep(c.parts[0].delay);
          } else {
            sock.write(head);
            if (c.headDelay) await sleep(c.headDelay);
          }
          for (const p of c.parts.slice(c.glueHead ? 1 : 0)) {
            if (sock.destroyed) break;
            sock.write(frame(c, p.data));
            if (p.delay) await sleep(p.delay);
          }
          if (c.framing === 'chunked' && !c.noLastChunk && !sock.destroyed) {
            sock.write(`0\r\n${(c.trailers ?? []).map((t) => t + '\r\n').join('')}\r\n`);
          }
          if (c.pipelined && !sock.destroyed) sock.write(c.pipelined);
        }
        if (c.end === 'rst') { sock.resetAndDestroy(); finish(); return; }
        if (c.end === 'fin') sock.end();
        await sleep(c.linger ?? 60);
        finish();
      } catch {
        finish();
      }
    });
  });
}

function frame(c, data) {
  if (c.framing !== 'chunked') return data;
  if (data.length === 0) return Buffer.alloc(0);
  return Buffer.concat([Buffer.from(data.length.toString(16) + '\r\n'), data, Buffer.from('\r\n')]);
}

const TYPES = {
  json: 'application/json',
  form: 'application/x-www-form-urlencoded',
};
const BODY = { json: '{"email":"a@b.invalid","password":"x"}', form: 'email=a%40b.invalid&password=x' };

const ct = (t) => `Content-Type: ${t}`;
const ce = (e) => `Content-Encoding: ${e}`;

/** The classic shape: complete frame + a few bytes in the same write, then more later. */
function trailing(frameBuf, delay = 2) {
  return [
    { data: Buffer.concat([frameBuf, bytes(4, 0)]), delay },
    { data: bytes(32 * 1024), delay },
    { data: bytes(128 * 1024, 0x42), delay: 40 },
  ];
}

export function deterministicCases() {
  const cases = [];
  const add = (name, c) => cases.push({ name, framing: 'cl', linger: 80, ...c });
  for (const enc of Object.keys(CODECS)) {
    const headerName = enc === 'rawdeflate' ? 'deflate' : enc;
    for (const [tk, type] of Object.entries(TYPES)) {
      const f = CODECS[enc](Buffer.from(BODY[tk]));
      const H = [ct(type), ce(headerName)];
      add(`${enc}/${tk}/trailing-zeros`, { head: H, parts: trailing(f) });
      add(`${enc}/${tk}/trailing-slow`, { head: H, parts: trailing(f, 120), linger: 300 });
      add(`${enc}/${tk}/trailing-after-response`, { head: H, parts: [{ data: f, delay: 300 }, { data: bytes(64 * 1024), delay: 50 }, { data: bytes(64 * 1024), delay: 100 }] });
      add(`${enc}/${tk}/trailing-chunked`, { head: H, framing: 'chunked', parts: trailing(f) });
      add(`${enc}/${tk}/trailing-chunked-trailers`, { head: [...H, 'Trailer: X-T'], framing: 'chunked', trailers: ['X-T: 1'], parts: trailing(f) });
      add(`${enc}/${tk}/second-member-valid`, { head: H, parts: [{ data: f, delay: 30 }, { data: f, delay: 30 }, { data: bytes(65536), delay: 30 }] });
      add(`${enc}/${tk}/second-member-corrupt`, { head: H, parts: [{ data: Buffer.concat([f, f.subarray(0, 10)]), delay: 5 }, { data: bytes(70000, 0xff), delay: 30 }] });
      add(`${enc}/${tk}/split-magic`, { head: H, parts: [{ data: f, delay: 5 }, { data: f.subarray(0, 1), delay: 20 }, { data: f.subarray(1, 2), delay: 20 }, { data: bytes(20000, 0), delay: 20 }] });
      add(`${enc}/${tk}/truncated-complete-cl`, { head: H, parts: [{ data: f.subarray(0, Math.max(1, f.length >> 1)) }] });
      add(`${enc}/${tk}/truncated-abort-rst`, { head: H, clDelta: 5000, parts: [{ data: f.subarray(0, Math.max(1, f.length >> 1)), delay: 30 }], end: 'rst' });
      add(`${enc}/${tk}/complete-frame-abort-fin`, { head: H, clDelta: 5000, parts: [{ data: f, delay: 30 }, { data: bytes(100), delay: 10 }], end: 'fin' });
      add(`${enc}/${tk}/complete-frame-abort-rst`, { head: H, clDelta: 5000, parts: [{ data: f, delay: 30 }, { data: bytes(100), delay: 1 }], end: 'rst' });
      add(`${enc}/${tk}/corrupt-middle`, { head: H, parts: [{ data: Buffer.concat([f.subarray(0, 12), bytes(2000, 0xee)]), delay: 10 }, { data: bytes(100000, 0x13), delay: 30 }] });
      add(`${enc}/${tk}/garbage-only`, { head: H, parts: [{ data: bytes(100, 0xaa), delay: 5 }, { data: bytes(100000, 0x55), delay: 30 }] });
      add(`${enc}/${tk}/expect-100`, { head: [...H, 'Expect: 100-continue'], headDelay: 60, parts: trailing(f) });
      add(`${enc}/${tk}/pipelined`, { head: H, parts: [{ data: Buffer.concat([f, bytes(8, 0)]) }], pipelined: `POST /api/v1/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: ${type}\r\nContent-Encoding: ${headerName}\r\nContent-Length: ${f.length + 4}\r\n\r\n`, linger: 150 });
      // Paths that error out of the reader early, with the decoder already piped.
      add(`${enc}/${tk}/bad-charset-utf-foo`, { head: [ct(`${type}; charset=utf-foo`), ce(headerName)], parts: [{ data: bytes(100, 0xaa), delay: 5 }, { data: bytes(100000, 0x55), delay: 30 }] });
      add(`${enc}/${tk}/bad-charset-utf-foo-trailing`, { head: [ct(`${type}; charset=utf-foo`), ce(headerName)], parts: trailing(f) });
      add(`${enc}/${tk}/bad-charset-klingon`, { head: [ct(`${type}; charset=klingon`), ce(headerName)], parts: trailing(f) });
      add(`${enc}/${tk}/charset-latin1`, { head: [ct(`${type}; charset=iso-8859-1`), ce(headerName)], parts: trailing(f) });
      add(`${enc}/${tk}/invalid-syntax-in-frame`, { head: H, parts: trailing(CODECS[enc](Buffer.from('{{{{ not json &&&=%%%'))) });
      add(`${enc}/${tk}/empty-frame`, { head: H, parts: trailing(CODECS[enc](Buffer.alloc(0))) });
      add(`${enc}/${tk}/glued-head`, { head: H, glueHead: true, parts: trailing(f, 0) });
    }
  }
  // Header spellings.
  const gz = CODECS.gzip(Buffer.from(BODY.json));
  const br = CODECS.br(Buffer.from(BODY.json));
  const zs = CODECS.zstd(Buffer.from(BODY.json));
  for (const [label, value, f] of [
    ['upper', 'GZIP', gz], ['mixed', 'GzIp', gz], ['padded', '   gzip   ', gz], ['tab', '\tgzip\t', gz], ['x-gzip', 'x-gzip', gz],
    ['identity', 'identity', gz], ['empty', '', gz], ['compress', 'compress', gz], ['stack-gg', 'gzip, gzip', CODECS.gzip(gz)],
    ['stack-gb', 'gzip, br', CODECS.br(gz)], ['stack-ig', 'identity, gzip', gz], ['trail-comma', 'gzip,', gz], ['lead-comma', ',gzip', gz],
    ['q', 'gzip;q=1', gz], ['ZSTD', 'ZSTD', zs], ['BR', 'BR', br], ['long', 'g'.repeat(8000), gz],
  ]) {
    add(`header/${label}`, { head: [ct(TYPES.json), ce(value)], parts: trailing(f) });
  }
  add('header/dup-same', { head: [ct(TYPES.json), ce('gzip'), ce('gzip')], parts: trailing(gz) });
  add('header/dup-diff', { head: [ct(TYPES.json), ce('gzip'), ce('br')], parts: trailing(gz) });
  add('header/dup-casing', { head: [ct(TYPES.json), 'content-ENCODING: gzip', 'CONTENT-encoding: identity'], parts: trailing(gz) });
  add('header/te-gzip-chunked', { head: [ct(TYPES.json), 'Transfer-Encoding: gzip, chunked'], framing: 'none', parts: [{ data: Buffer.concat([Buffer.from(gz.length.toString(16) + '\r\n'), gz, Buffer.from('\r\n0\r\n\r\n')]) }] });
  add('header/dup-content-type', { head: [ct(TYPES.form), ct(TYPES.json), ce('gzip')], parts: trailing(gz) });
  // Content types the parsers should skip.
  for (const t of ['text/plain', 'application/octet-stream', 'multipart/form-data; boundary=x', 'application/vnd.api+json', 'APPLICATION/JSON', 'application/json;;;;charset=', 'a', 'application/json; charset="utf-16"', 'application/json; charset=utf-32be', 'application/json; charset=utf-7']) {
    add(`ctype/${t}`, { head: [ct(t), ce('gzip')], parts: trailing(gz) });
  }
  add('ctype/none', { head: [ce('gzip')], parts: trailing(gz) });
  for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PROPFIND']) {
    add(`method/${method}`, { method, head: [ct(TYPES.json), ce('gzip')], parts: trailing(gz) });
  }
  for (const path of ['/', '/nope', '/health/ready', '/api/v1/maintenance', '/api/v1/transactions', '/api/v1/auth/password-reset', '/%ZZ', '*']) {
    add(`path/${path}`, { path, head: [ct(TYPES.json), ce('gzip')], parts: trailing(gz) });
  }
  add('http10/trailing', { http: '1.0', head: [ct(TYPES.json), ce('gzip')], parts: trailing(gz) });
  // Bounded bombs: at most 50 MB decompressed.
  const big = Buffer.alloc(50 * 1024 * 1024, 0x20);
  for (const enc of ['gzip', 'deflate', 'br', 'zstd']) {
    const bomb = CODECS[enc](big);
    add(`bomb50MB/${enc}`, { head: [ct(TYPES.json), ce(enc)], parts: [{ data: bomb, delay: 200 }], linger: 600 });
    add(`bomb50MB/${enc}+trailing`, { head: [ct(TYPES.json), ce(enc)], parts: [{ data: Buffer.concat([bomb, bytes(4, 0)]), delay: 5 }, { data: bytes(256 * 1024), delay: 300 }], linger: 600 });
    add(`bomb50MB/${enc}/abort`, { head: [ct(TYPES.json), ce(enc)], clDelta: 100, parts: [{ data: bomb, delay: 2 }], end: 'rst' });
  }
  // urlencoded limits through compression.
  add('form/param-limit', { head: [ct(TYPES.form), ce('gzip')], parts: trailing(CODECS.gzip(Buffer.from('a=1&'.repeat(3000)))) });
  add('form/depth', { head: [ct(TYPES.form), ce('gzip')], parts: trailing(CODECS.gzip(Buffer.from('a' + '[b]'.repeat(200) + '=1'))) });
  add('form/hostile-keys', { head: [ct(TYPES.form)], parts: [{ data: Buffer.from('x[constructor][isBuffer]=y&__proto__[a]=1&a[]=1,2,3&toString=1&a[toString]=x&b[999999999]=1') }] });
  // Slow dribble: one byte at a time through the whole frame and beyond.
  for (const enc of ['gzip', 'br', 'zstd']) {
    const f = Buffer.concat([CODECS[enc](Buffer.from(BODY.json)), Buffer.alloc(20, 0)]);
    add(`dribble/${enc}`, { head: [ct(TYPES.json), ce(enc)], parts: [...f].map((b) => ({ data: Buffer.from([b]), delay: 8 })) });
  }
  return cases;
}

export function randomCase(rnd, i) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const enc = pick(Object.keys(CODECS));
  const tk = pick(['json', 'form']);
  const body = pick([BODY[tk], '', '{', 'x'.repeat(Math.floor(rnd() * 200000)), 'a=1&'.repeat(Math.floor(rnd() * 1500))]);
  let f = CODECS[enc](Buffer.from(body));
  const mutation = pick(['none', 'cut', 'flip', 'dup', 'prefix']);
  if (mutation === 'cut') f = f.subarray(0, Math.floor(rnd() * f.length));
  if (mutation === 'flip' && f.length) { f = Buffer.from(f); for (let k = 0; k < 1 + rnd() * 4; k++) f[Math.floor(rnd() * f.length)] ^= 1 << Math.floor(rnd() * 8); }
  if (mutation === 'dup') f = Buffer.concat([f, f]);
  if (mutation === 'prefix') f = Buffer.concat([bytes(1 + Math.floor(rnd() * 5), Math.floor(rnd() * 256)), f]);
  const tail = Buffer.alloc(Math.floor(rnd() * (rnd() < 0.2 ? 400000 : 200)), Math.floor(rnd() * 256));
  const all = Buffer.concat([f, tail]);
  const parts = [];
  let off = 0;
  const cuts = 1 + Math.floor(rnd() * 6);
  for (let k = 0; k < cuts; k++) {
    const next = k === cuts - 1 ? all.length : off + Math.floor(rnd() * (all.length - off + 1));
    parts.push({ data: all.subarray(off, next), delay: pick([0, 0, 1, 2, 5, 15, 40]) });
    off = next;
  }
  const charset = pick(['', '', '', '; charset=utf-8', '; charset=utf-foo', '; charset=utf-16', '; charset=iso-8859-1', '; charset=bad']);
  return {
    name: `rnd#${i}:${enc}/${tk}/${mutation}/tail=${tail.length}`,
    head: [ct(TYPES[tk] + charset), ce(enc === 'rawdeflate' ? 'deflate' : enc), ...(rnd() < 0.05 ? ['Expect: 100-continue'] : [])],
    framing: rnd() < 0.35 ? 'chunked' : 'cl',
    clDelta: rnd() < 0.15 ? Math.floor(rnd() * 3000) - 3 : 0,
    parts: parts.filter((p) => p.data.length),
    end: pick(['wait', 'wait', 'wait', 'fin', 'rst']),
    glueHead: rnd() < 0.2,
    noLastChunk: rnd() < 0.1,
    linger: pick([20, 40, 80]),
  };
}

/** Non-body ways to try to bring the process down, all anonymous. */
export function protocolCases() {
  const raw = (name, text, extra = {}) => ({ name: `proto/${name}`, raw: true, parts: [{ data: Buffer.from(text, 'latin1'), delay: 20 }], linger: 100, ...extra });
  const H = 'Host: 127.0.0.1\r\n';
  const out = [
    raw('garbage', '\x00\x01\x02GARBAGE\r\n\r\n'),
    raw('huge-header', `GET /health/live HTTP/1.1\r\n${H}X-A: ${'a'.repeat(70000)}\r\n\r\n`),
    raw('many-headers', `GET /health/live HTTP/1.1\r\n${H}${'X-B: 1\r\n'.repeat(3000)}\r\n`),
    raw('huge-url', `GET /${'a'.repeat(70000)} HTTP/1.1\r\n${H}\r\n`),
    raw('bad-percent', `GET /api/v1/%E0%A4%A HTTP/1.1\r\n${H}\r\n`),
    raw('bad-percent-param', `GET /api/v1/accounts/%ff HTTP/1.1\r\n${H}\r\n`),
    raw('null-in-path', `GET /api/v1/%00 HTTP/1.1\r\n${H}\r\n`),
    raw('double-slash-bracket', `GET //[ HTTP/1.1\r\n${H}\r\n`),
    raw('absolute-form', `GET http://[::bad HTTP/1.1\r\n${H}\r\n`),
    raw('asterisk', `OPTIONS * HTTP/1.1\r\n${H}\r\n`),
    raw('connect', `CONNECT a:443 HTTP/1.1\r\n${H}\r\n`),
    raw('upgrade-ws', `GET /health/live HTTP/1.1\r\n${H}Upgrade: websocket\r\nConnection: Upgrade\r\n\r\n`),
    raw('h2c', `GET /health/live HTTP/1.1\r\n${H}Upgrade: h2c\r\nConnection: Upgrade, HTTP2-Settings\r\nHTTP2-Settings: AAMAAABk\r\n\r\n`),
    raw('h2-preface', 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'),
    raw('expect-weird', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Expect: banana\r\nContent-Length: 0\r\n\r\n`),
    raw('bad-chunk', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n{}\r\n`),
    raw('bad-chunk-gzip', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: application/json\r\nContent-Encoding: gzip\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n{}\r\n`),
    raw('cl-te', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: application/json\r\nContent-Length: 4\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n`),
    raw('cl-neg', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Length: -1\r\n\r\n`),
    raw('cl-huge', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: application/json\r\nContent-Length: 99999999999999999999\r\n\r\n{}`),
    raw('no-host', 'GET /health/live HTTP/1.1\r\n\r\n'),
    raw('multi-host', `GET /health/live HTTP/1.1\r\n${H}Host: b\r\n\r\n`),
    raw('cookie-bad', `GET /api/v1/accounts HTTP/1.1\r\n${H}Cookie: home_erp_session=%E0%A4%A; a=j:{"x":; b=s:abc\r\n\r\n`),
    raw('cookie-json', `GET /api/v1/accounts HTTP/1.1\r\n${H}Cookie: home_erp_session=j:{"toString":1}\r\n\r\n`),
    raw('origin-bad', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Origin: http://[\r\nContent-Length: 0\r\n\r\n`),
    raw('xff-bad', `POST /api/v1/auth/login HTTP/1.1\r\n${H}X-Forwarded-For: ,,::ffff:999.1.1.1, ${'1,'.repeat(2000)}\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}`),
    raw('xfh-bad', `GET /health/live HTTP/1.1\r\n${H}X-Forwarded-Host: [[[\r\nX-Forwarded-Proto: ,,,\r\n\r\n`),
    raw('accept-bad', `GET /api/v1/nope HTTP/1.1\r\n${H}Accept: ${','.repeat(8000)}\r\n\r\n`),
    raw('range', `GET /api/docs/swagger-ui.css HTTP/1.1\r\n${H}Range: bytes=-,${'0-,'.repeat(1000)}\r\n\r\n`),
    raw('if-modified', `GET /health/live HTTP/1.1\r\n${H}If-None-Match: ${'"a",'.repeat(2000)}\r\n\r\n`),
    raw('qs-nested', `GET /api/v1/maintenance?x[constructor][isBuffer]=y&a[__proto__]=1&${'q[]=1&'.repeat(1500)} HTTP/1.1\r\n${H}\r\n`),
    raw('multipart-anon', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: multipart/form-data; boundary=b\r\nContent-Length: 60\r\n\r\n--b\r\nContent-Disposition: form-data; name="a[999999999]"\r\n\r\n1`),
    raw('slowloris-rst', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a":`, { end: 'rst' }),
    raw('half-close', `POST /api/v1/auth/login HTTP/1.1\r\n${H}Content-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a":`, { end: 'fin' }),
  ];
  return out;
}
