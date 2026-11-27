import net from 'node:net';
import zlib from 'node:zlib';
const port = Number(process.argv[2]);
const frame = zlib.gzipSync(Buffer.from('{"email":"a@b.invalid","password":"x"}'));
const parts = [Buffer.concat([frame, Buffer.alloc(4)]), Buffer.alloc(32*1024), Buffer.alloc(128*1024,0x42)];
const length = parts.reduce((n,p)=>n+p.length,0);
const sock = net.connect(port, '127.0.0.1');
let out = '';
sock.on('data', d => out += d.toString('latin1'));
sock.on('close', () => console.log('closed. head:', out.split('\r\n\r\n')[0] || '(none)'));
sock.on('error', e => console.log('err', e.message));
await new Promise(r => sock.on('connect', r));
sock.write(`POST /api/v1/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Encoding: 0\r\nContent-Length: ${length}\r\n\r\n`);
for (const p of parts) { sock.write(p); await new Promise(r=>setTimeout(r,30)); }
await new Promise(r=>setTimeout(r,500));
sock.destroy();
