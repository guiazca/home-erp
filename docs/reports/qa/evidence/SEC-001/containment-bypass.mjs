// Tries to get a compressed body past the proxy rule: header casing, duplicates, other codecs.
import net from 'node:net';
import zlib from 'node:zlib';
const u = new URL(process.argv[2]); if (u.hostname !== '127.0.0.1') throw new Error('loopback only');
const send = (name, headerLines, body) => new Promise((resolve) => {
  const s = net.connect(Number(u.port), '127.0.0.1'); let out = '';
  s.on('data', (d) => (out += d)); s.on('error', () => {});
  s.on('connect', () => { s.write(`POST /api/v1/any-path HTTP/1.1\r\nHost: ${u.host}\r\nContent-Type: application/json\r\n${headerLines}Content-Length: ${body.length}\r\nConnection: close\r\n\r\n`); s.write(body); });
  setTimeout(() => { s.destroy(); console.log(`${name}: ${out.split('\r\n')[0] || '(no response)'}`); resolve(); }, 600);
});
const gz = zlib.gzipSync('{}');
await send('lowercase gzip', 'content-encoding: gzip\r\n', gz);
await send('UPPERCASE', 'CONTENT-ENCODING: GZIP\r\n', gz);
await send('deflate', 'Content-Encoding: deflate\r\n', zlib.deflateSync('{}'));
await send('br', 'Content-Encoding: br\r\n', zlib.brotliCompressSync('{}'));
await send('empty header then gzip', 'Content-Encoding: \r\nContent-Encoding: gzip\r\n', gz);
await send('identity then gzip', 'Content-Encoding: identity\r\nContent-Encoding: gzip\r\n', gz);
await send('underscore name', 'Content_Encoding: gzip\r\n', gz);
await send('obs-fold', 'Content-Encoding:\r\n gzip\r\n', gz);
