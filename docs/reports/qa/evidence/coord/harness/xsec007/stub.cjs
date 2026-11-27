// Stand-in for the API: answers 200 and echoes whether a Content-Encoding header reached it.
require('node:http').createServer((req, res) => {
  const seen = req.headers['content-encoding'];
  req.resume(); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ reached: true, contentEncoding: seen === undefined ? null : seen })); });
}).listen(3333, '0.0.0.0');
