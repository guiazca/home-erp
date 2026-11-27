// usage: node crash-one.mjs <port> <caseNameSubstring> [times]
// Sends one named variant from crash-lib.mjs's deterministic set against a running server.
import { deterministicCases, send, sleep } from './crash-lib.mjs';
const [port, name, times = '1'] = process.argv.slice(2);
const c = deterministicCases().find((x) => x.name === name);
if (!c) { console.log('unknown case', name); process.exit(2); }
for (let i = 0; i < Number(times); i++) {
  const status = await send(Number(port), c);
  console.log(name, '->', status || '(no response)');
  await sleep(200);
}
