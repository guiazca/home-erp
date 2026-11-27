#!/usr/bin/env bash
# Repeats, one at a time and with the host less loaded, the failures that host load could explain.
set -uo pipefail
cd "$(dirname "$0")/.."
echo "== pay-vs-cancel (40 rounds) $(uptime)"
docker exec home-erp-qa-concurrency-pg psql -U qa -d qa -qc 'drop database if exists repro with (force)' -c 'create database repro template repro_tpl'
harness/serve.sh 3348 repro api-repeat.log; node harness/wait-ready.mjs http://127.0.0.1:3348
QA_DB=repro ONLY='pay vs cancel purchase' node harness/races.mjs http://127.0.0.1:3348 40 20261126
echo "== dashboard, 20 parallel x3 $(uptime)"
QA_DB=repro node --input-type=module -e '
const { household, burst, tally } = await import(process.cwd() + "/harness/lib.mjs");
process.argv[2] = "http://127.0.0.1:3348";
const hh = await household("http://127.0.0.1:3348"); const A = await hh.account(); for (let i = 0; i < 30; i++) await hh.expense(A, "1.00");
const all = []; for (let w = 0; w < 3; w++) all.push(...await burst(20, () => hh.c.get("/dashboard/summary")));
const ms = all.map((r) => r.ms).sort((a, b) => a - b); console.log(JSON.stringify({ requests: all.length, statuses: tally(all), p50ms: ms[30], maxms: ms.at(-1) }));
'
kill "$(cat api-repeat.log.pid)"
echo "== 5xx in the repeat API log: $(grep -c unhandled_error api-repeat.log)"
echo "== CON-011 again $(uptime)"
node harness/run-repros.mjs 3348 CON-011
echo "== done $(uptime)"
