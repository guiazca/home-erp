// Baseline: what one trivial query costs on this host, seen by Prisma on macOS (through Docker Desktop's
// published port) and by pgbench inside the database container. Explains how much of an N+1 endpoint is
// round trips that depend on this host.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import * as C from './lib/common.mjs';

const { PrismaClient } = createRequire(`${C.REPO}/apps/api/package.json`)('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: C.dbUrl('qa') } } });
const out = { before: C.host('rtt before') };
try {
  await prisma.$queryRawUnsafe('SELECT 1');
  const run = async (n, parallel) => {
    const times = []; const t0 = performance.now();
    await Promise.all(Array.from({ length: parallel }, async () => { for (let i = 0; i < n / parallel; i++) { const t = performance.now(); await prisma.$queryRawUnsafe('SELECT 1'); times.push(performance.now() - t); } }));
    const s = C.summary(times);
    const fine = [...times].sort((a, b) => a - b);
    return { parallel, n: times.length, p50ms: +fine[Math.floor(fine.length / 2)].toFixed(3), p95ms: s.p95, meanMs: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(3), wallMs: Math.round(performance.now() - t0) };
  };
  out.prismaThroughPublishedPort = [await run(3000, 1), await run(3000, 3), await run(3000, 10)];
} finally { await prisma.$disconnect(); }
const bench = execFileSync('docker', ['exec', '-i', C.PG, 'sh', '-c', 'cat > /var/lib/postgresql/qa-one.sql && pgbench -n -M prepared -c 1 -T 5 -f /var/lib/postgresql/qa-one.sql -U qa qa 2>&1; rm -f /var/lib/postgresql/qa-one.sql'], { input: 'select 1;\n', encoding: 'utf8' });
out.pgbenchInsideContainer = bench.split('\n').filter((l) => /latency average|^tps/.test(l));
out.after = C.host('rtt after');
C.saveJson('rtt.json', out);
console.log(JSON.stringify(out, null, 1));
