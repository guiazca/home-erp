#!/usr/bin/env node
// Peak concurrent connections per database, from the PostgreSQL log
// (log_connections / log_disconnections). No polling of the server.
import { readFileSync } from 'node:fs';
const lines = readFileSync(process.argv[2], 'utf8').split('\n');
const open = new Map();
const perDb = new Map();
let all = 0, peakAll = 0, peakAllAt = '';
for (const line of lines) {
  const m = /^(\S+ \S+) \S+ \[(\d+)\] db=(\S*) LOG: +(.*)$/.exec(line);
  if (!m) continue;
  const [, at, pid, db, msg] = m;
  if (msg.startsWith('connection authorized')) {
    const name = /database=(\S+)/.exec(msg)?.[1] ?? db;
    open.set(pid, name);
    const s = perDb.get(name) ?? { now: 0, peak: 0, total: 0 };
    s.now++; s.total++; s.peak = Math.max(s.peak, s.now); perDb.set(name, s);
    if (++all > peakAll) { peakAll = all; peakAllAt = at; }
  } else if (msg.startsWith('disconnection') && open.has(pid)) {
    perDb.get(open.get(pid)).now--; open.delete(pid); all--;
  }
}
const suiteDbs = [...perDb].filter(([n]) => /_it$/.test(n));
console.log(JSON.stringify({ peakServerWide: peakAll, peakAllAt, peakPerSuiteDb: Math.max(0, ...suiteDbs.map(([, s]) => s.peak)), suiteDbs: suiteDbs.length, connectionsOpened: suiteDbs.reduce((n, [, s]) => n + s.total, 0), stillOpen: open.size }));
const severity = {};
const interesting = [];
for (const line of lines) {
  const m = /\[(\d+)\] db=(\S*) (ERROR|FATAL|PANIC|WARNING): +(.*)$/.exec(line);
  if (m) { const k = `${m[3]}: ${m[4].replace(/"[^"]*"/g, '"…"').replace(/\d+/g, 'N').slice(0, 110)}`; severity[k] = (severity[k] ?? 0) + 1; }
  if (/deadlock|too many clients|remaining connection slots|still waiting for|could not serialize|out of memory|terminating connection/i.test(line)) interesting.push(line.slice(0, 220));
}
console.log(JSON.stringify(severity, null, 1));
console.log('lock-wait/deadlock/slot lines:', interesting.length);
for (const l of interesting.slice(0, 12)) console.log('  ' + l);
