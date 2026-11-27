#!/usr/bin/env bash
# BKP-013: leftovers of an interrupted restore survive a SUCCESSFUL recovery (QA image with pause points).
# usage: BKP-013.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
HOOKS=1
. "$(dirname "$0")/_stack.sh" "${1:-}"
node s8-interrupt.mjs p2-after-create-db kill-agent || true
node -e '
const o = require(process.argv[1]);
if (!o.recovered) { console.log("recovery did not converge: inconclusive"); process.exit(2); }
const dbs = o.recovered.databases.filter((d) => /_restore_\d{8}T\d{6}Z\|/.test(d) && !/_pre_restore_/.test(d));
const dirs = o.recovered.leftoverFiles.filter((f) => f.startsWith(".restore-staging-"));
console.log("orphan databases after recovery:", dbs, "| staging folders:", dirs);
const bad = dbs.length + dirs.length > 0;
console.log(bad ? "DEFECT PRESENT: leftovers of the interrupted restore were not removed" : "defect absent");
process.exit(bad ? 1 : 0);
' "$A/evidence/interrupt/p2-after-create-db-kill-agent.json"
