// What the API's parsers do with Content-Encoding "" / "0" and PLAIN (uncompressed) bodies.
// Usage: node api-empty-and-zero.cjs <directory from which express resolves>
const { createRequire } = require('node:module');
const path = require('node:path');
const net = require('node:net');
const viaNest = createRequire(createRequire(path.join(process.argv[2], 'x.js')).resolve('@nestjs/platform-express'));
const express = viaNest('express');
const bpPath = createRequire(viaNest.resolve('express')).resolve('body-parser/package.json');
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ limit: '1mb', extended: true }));
app.all('/t', (req, res) => res.json({ got: req.body ?? null }));
app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
const server = app.listen(0, '127.0.0.1', async () => {
  const send = (lines, type, body) => new Promise((resolve) => {
    const s = net.connect(server.address().port, '127.0.0.1');
    let out = '';
    s.setTimeout(5000, () => s.destroy());
    s.on('connect', () => s.write(['POST /t HTTP/1.1', 'Host: x', 'Connection: close', `Content-Type: ${type}`, ...lines, `Content-Length: ${body.length}`].join('\r\n') + '\r\n\r\n' + body));
    s.on('data', (d) => (out += d));
    s.on('close', () => resolve(out.split(' ')[1] + ' ' + out.split('\r\n\r\n')[1]));
  });
  console.log('body-parser', require(bpPath).version);
  for (const [name, lines] of [['absent', []], ['empty', ['Content-Encoding:']], ['spaces', ['Content-Encoding:    ']], ['empty+empty', ['Content-Encoding:', 'Content-Encoding:']], ['"0"', ['Content-Encoding: 0']]])
    for (const [type, body] of [['application/json', '{"a":1}'], ['application/x-www-form-urlencoded', 'a=1']])
      console.log(name.padEnd(12), type.padEnd(34), await send(lines, type, body));
  server.close();
});
setTimeout(() => process.exit(3), 40000).unref();
