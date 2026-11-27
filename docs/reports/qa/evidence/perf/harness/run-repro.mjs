// Runs one reproduction against a brand new database and API. usage: node run-repro.mjs <ID> [extra args]
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import * as C from './lib/common.mjs';

const [id, ...args] = process.argv.slice(2);
const db = `repro_${id.toLowerCase().replace(/\W/g, '')}`;
C.psql('qa', `drop database if exists ${db} with (force)`);
C.psql('qa', `create database ${db}`);
execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: `${C.REPO}/apps/api`, env: { ...process.env, DATABASE_URL: C.dbUrl(db) }, stdio: 'ignore' });
const srv = C.startApi(db, { tag: db });
let code = -1; let output = '';
try {
  await srv.ready;
  C.host(`repro ${id} before`, [srv.pid]);
  code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [`${C.DIR}/repro/${id}.mjs`, `${C.BASE}/api/v1`, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { output += d; process.stdout.write(d); });
    child.on('exit', resolve);
  });
  C.host(`repro ${id} after`, [srv.pid]);
} finally {
  await srv.stop();
  writeFileSync(`${C.DIR}/evidence/repro-${id}.txt`, `$ node repro/${id}.mjs ${C.BASE}/api/v1 ${args.join(' ')}\n${output}exit code: ${code}\n`);
  C.psql('qa', `drop database if exists ${db} with (force)`);
}
console.log(`exit code: ${code}`);
