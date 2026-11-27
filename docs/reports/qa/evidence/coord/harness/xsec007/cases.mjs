// Raw requests (header bytes exactly as written) against one nginx on loopback. usage: node cases.mjs <port>
import net from 'node:net';
const port = Number(process.argv[2]);
const CASES = [
  ['no header', []], ['empty value', ['Content-Encoding: ']], ['"0"', ['Content-Encoding: 0']], ['"0" no space', ['Content-Encoding:0']],
  ['lower-case name, "0"', ['content-encoding: 0']], ['"0" padded', ['Content-Encoding:   0   ']], ['"00"', ['Content-Encoding: 00']], ['"false"', ['Content-Encoding: false']],
  ['identity', ['Content-Encoding: identity']], ['gzip', ['Content-Encoding: gzip']], ['GZIP', ['Content-Encoding: GZIP']], ['br', ['Content-Encoding: br']],
  ['twice: empty, gzip', ['Content-Encoding: ', 'Content-Encoding: gzip']], ['twice: 0, gzip', ['Content-Encoding: 0', 'Content-Encoding: gzip']], ['twice: gzip, empty', ['Content-Encoding: gzip', 'Content-Encoding: ']],
];
const send = (headers) => new Promise((resolve, reject) => {
  const body = '{"a":1}';
  const sock = net.connect(port, '127.0.0.1', () => sock.write(['POST /api/v1/xsec007-probe HTTP/1.1', 'Host: 127.0.0.1', 'Content-Type: application/json', `Content-Length: ${body.length}`, 'Connection: close', ...headers, '', body].join('\r\n')));
  let out = ''; sock.setTimeout(5000, () => { sock.destroy(); reject(new Error('timeout')); });
  sock.on('data', (c) => { out += c; }); sock.on('error', reject);
  sock.on('close', () => { const status = Number(out.split(' ')[1]); const m = /\{"reached":true.*\}/.exec(out); resolve({ status, reached: m ? JSON.parse(m[0]) : null }); });
});
for (const [name, headers] of CASES) {
  const r = await send(headers);
  console.log(`${name.padEnd(22)} ${r.status}  ${r.reached ? `reached the API with ${JSON.stringify(r.reached.contentEncoding)}` : 'stopped at nginx'}`);
}
