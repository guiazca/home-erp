// Independent check of GHSA-jqcg-44mw-7w3h against the INSTALLED proxy-addr, with the
// exact trust values the repository ships. Seeded; no network.
import { createRequire } from 'node:module';
const require = createRequire('<repo>/node_modules/.pnpm/proxy-addr@2.0.7/node_modules/proxy-addr/index.js');
const proxyaddr = require('<repo>/node_modules/.pnpm/proxy-addr@2.0.7/node_modules/proxy-addr/index.js');

const SEED = 20261126;
let s = SEED;
const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
const octets = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
// independent oracle: which IPv4 addresses are loopback/RFC1918
const isPrivate4 = (a) => {
  const [x, y] = a.split('.').map(Number);
  return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168);
};

const samples = [];
for (let i = 0; i < 200000; i++) samples.push(octets(rnd()));
samples.push('8.8.8.8', '1.2.3.4', '203.0.113.7', '100.64.0.1', '169.254.1.1', '0.0.0.1', '172.15.255.255', '172.32.0.0', '192.169.0.1', '11.0.0.1');

for (const config of [['loopback', 'uniquelocal'], ['loopback']]) {
  const trust = proxyaddr.compile([...config]);
  let wrong = 0, tested = 0;
  for (const a of samples) {
    for (const form of [a, `::ffff:${a}`]) {
      tested++;
      const expected = config.includes('uniquelocal') ? isPrivate4(a) : a.startsWith('127.');
      if (trust(form, 0) !== expected) wrong++;
    }
  }
  // arbitrary public IPv6 must never be trusted
  for (const v6 of ['2001:db8::1', '2a01:4f8::2', '::2', '::', 'fe80::1', 'fbff::1', 'fe00::1']) { tested++; if (trust(v6, 0)) wrong++; }
  console.log(JSON.stringify({ config, tested, disagreements: wrong, seed: SEED }));
}
// Positive control: the installed library IS the vulnerable one with the bad notation.
const bad = proxyaddr.compile(['::ffff:10.0.0.0/8']);
console.log(JSON.stringify({ positiveControl: "::ffff:10.0.0.0/8", trusts_8_8_8_8: bad('8.8.8.8', 0), version: require('<repo>/node_modules/.pnpm/proxy-addr@2.0.7/node_modules/proxy-addr/package.json').version }));
console.log(JSON.stringify({ positiveControl: '::/1', trusts_203_0_113_7: proxyaddr.compile(['::/1'])('203.0.113.7', 0) }));
