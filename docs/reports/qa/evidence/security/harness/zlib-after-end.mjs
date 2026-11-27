import zlib from 'node:zlib';
const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
for (const [name, mk, enc] of [['gzip', zlib.createGunzip, zlib.gzipSync], ['deflate', zlib.createInflate, zlib.deflateSync], ['br', zlib.createBrotliDecompress, zlib.brotliCompressSync]]) {
  for (const tail of ['JUNK', '', '\0\0\0\0', '\x1f\x8b\x08\x00garbage']) {
    const s = mk(); const ev = [];
    s.on('data', () => {}).on('end', () => ev.push('end')).on('error', (e) => ev.push('error:' + e.code + ':' + e.message));
    s.write(Buffer.concat([enc(Buffer.from('{"a":1}')), Buffer.from(tail, 'latin1')]));
    await sleep(60); const first = [...ev];
    s.write(Buffer.alloc(32768, 0x41)); await sleep(60); s.write(Buffer.alloc(100, 0x42)); await sleep(60);
    console.log(name, JSON.stringify(tail), 'after frame:', JSON.stringify(first), 'after more:', JSON.stringify(ev.slice(first.length)));
  }
}
console.log(process.version);
