// Negative controls: ordinary and malformed gzip bodies must not kill the API.
import zlib from 'node:zlib';
const base = process.argv[2];
const alive = async () => { try { return (await fetch(base + '/api/v1/maintenance', { signal: AbortSignal.timeout(2000) })).status === 200; } catch { return false; } };
const send = async (name, body) => {
  let status; try { status = (await fetch(base + '/api/v1/any-path', { method: 'POST', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }, body, signal: AbortSignal.timeout(3000) })).status; } catch (e) { status = e.name; }
  console.log(`control ${name}: status=${status} alive_after=${await alive()}`);
};
await send('valid-gzip', zlib.gzipSync('{}'));
await send('invalid-gzip', Buffer.from('not gzip at all'));
await send('valid-gzip-large', zlib.gzipSync(JSON.stringify({ a: 'x'.repeat(200000) })));
