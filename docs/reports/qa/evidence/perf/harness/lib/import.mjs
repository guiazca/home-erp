// Shared import helpers: seeded CSV, long requests without client timeout, and residue/ledger checks.
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as C from './common.mjs';

export const MAPPING = { date: 'Data', description: 'Descricao', amount: 'Valor', dateFormat: 'ISO', decimalSeparator: '.' };

export function csv(lines, seed, today = '2026-11-27') {
  const rnd = C.mulberry32(seed);
  const out = ['Data;Descricao;Valor'];
  let sum = 0n;
  for (let i = 0; i < lines; i++) {
    const cents = 100 + Math.floor(rnd() * 20000);
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - Math.floor(rnd() * 60) * 86400000).toISOString().slice(0, 10);
    sum += C.micro(C.cents(cents));
    out.push(`${date};Compra importada ${seed}-${i};-${C.cents(cents).slice(0, -4)}`);
  }
  return { content: out.join('\n'), sum };
}

/** POST with node:http: undici would give up on headers after 300 s. */
export function longPost(cookie, path, body, port = C.API_PORT) {
  const data = Buffer.from(JSON.stringify(body));
  const t0 = performance.now();
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: `/api/v1${path}`, headers: { 'content-type': 'application/json', 'content-length': data.length, cookie } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
        resolve({ status: res.statusCode, ms: performance.now() - t0, bytes: Buffer.byteLength(text), json, text, requestBytes: data.length });
      });
    });
    req.setTimeout(0);
    req.on('error', (e) => resolve({ status: 0, ms: performance.now() - t0, bytes: 0, json: null, text: e.message, requestBytes: data.length }));
    req.end(data);
  });
}

const countFiles = (dir) => { try { return readdirSync(dir).reduce((n, f) => { const p = join(dir, f); return n + (statSync(p).isDirectory() ? countFiles(p) : 1); }, 0); } catch { return 0; } };
export function residue(db) {
  const [r] = C.rows(db, `select (select count(*) from import_batches), (select count(*) from imported_records), (select count(*) from file_objects), (select count(*) from transactions)`);
  return { batches: +r[0], records: +r[1], fileObjects: +r[2], transactions: +r[3], storedFiles: countFiles(`${C.DIR}/files/${db}`) };
}
export const accountSum = (db, accountId) => C.micro(C.one(db, `select coalesce(sum(p.amount),0) from postings p join transactions t on t.id=p."transactionId" where p."accountId"='${accountId}' and t.status<>'CANCELLED'`));
export const unbalanced = (db) => Number(C.one(db, 'select count(*) from (select "transactionId", currency from postings group by 1,2 having sum(amount) <> 0) x'));
export function cloneDb(from, to) {
  C.psql('qa', `drop database if exists ${to} with (force)`);
  C.psql('qa', `create database ${to} template ${from}`);
}
export const dropDb = (db) => C.psql('qa', `drop database if exists ${db} with (force)`);
export function p2028InLog(tag) {
  try { return (readFileSync(`${C.DIR}/logs/api-${tag}.log`, 'utf8').match(/P2028|Transaction already closed|Transaction not found/g) ?? []).length; } catch { return 0; }
}
import { readFileSync } from 'node:fs';
