// Fresh database + API whose STORAGE_DIR is on the mounted small volume, then CON-016. usage: node run-repro-016.mjs <port>
import { spawnSync } from 'node:child_process';
import { startApi, ROOT } from './apiproc.mjs';
const api = await startApi({ port: Number(process.argv[2]), db: 'repro', env: { STORAGE_DIR: `${ROOT}mnt/r16/storage` }, log: 'api-repro16.log' });
const r = spawnSync('node', [`${ROOT}repro/CON-016.mjs`, api.base], { encoding: 'utf8', env: { PATH: process.env.PATH, QA_STORAGE_MNT: `${ROOT}mnt/r16` } });
console.log(`=== CON-016 exit=${r.status}\n${(r.stdout + r.stderr).trim()}`);
await api.kill();
