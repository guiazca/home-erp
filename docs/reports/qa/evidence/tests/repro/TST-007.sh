#!/usr/bin/env bash
# people.itest.ts depends on test order (vitest shuffle, seed 11). exit 1 = present.
# Prerequisites: ./_setup.sh
A="$(cd "$(dirname "$0")/.." && pwd)"; export TMPDIR="$A/tmp"
docker exec home-erp-qa-tests-pg psql -U qa -d qa -qc "drop database if exists shufrepro11_it with (force)"
"$A/harness/shuffle.sh" repro yes 11
grep -q "registration creates the person" "$A/evidence/shuffle-repro.tsv" && { echo "DEFECT PRESENT"; exit 1; }
exit 0
