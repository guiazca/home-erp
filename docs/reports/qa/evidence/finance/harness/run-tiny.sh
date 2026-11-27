#!/usr/bin/env bash
# Own throwaway DB + API, tiny hand-verified set, then full cleanup. Meant to run in the background.
D="$(cd "$(dirname "$0")/.." && pwd)"
SP="$(cd "$D/../.." && pwd)"
cd "$D"
"$SP/bin/qa-pg.sh" up finance 5442 || exit 2
harness/api.sh start tiny1 || { "$SP/bin/qa-pg.sh" down finance; exit 2; }
node harness/tiny.mjs --base http://127.0.0.1:3342 > evidence/tiny.txt 2>&1
echo "tiny exit=$?"
cat evidence/tiny.txt
harness/api.sh stop
"$SP/bin/qa-pg.sh" down finance
