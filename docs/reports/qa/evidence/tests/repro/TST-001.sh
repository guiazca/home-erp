#!/usr/bin/env bash
# The recurring-charges integration test fails when today is day 6..25. exit 1 = present.
# Prerequisites: ./_setup.sh
A="$(cd "$(dirname "$0")/.." && pwd)"; export TMPDIR="$A/tmp"
exec node "$A/harness/date-window.mjs" 2026-12-05 2026-12-06 2026-12-25 2026-12-26
