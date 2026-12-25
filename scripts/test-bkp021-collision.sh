#!/usr/bin/env bash
# Test BKP-021: timestamp collision detection on disk.
# Runs the real get_unique_stamp() of deploy/scripts/restore-live.sh, extracted from
# the file, against each directory a restore leaves behind. Database collisions and
# PostgreSQL errors are covered by test-bkp021-regression.sh.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$TEST_DIR"' EXIT

die() { echo "ERROR: $*" >&2; exit 1; }
# No database exists: every collision below comes from a directory.
db_state() { return 1; }
# A fixed clock, so that only the collision can change the stamp.
date() {
  case "$*" in
    '-u +%Y%m%dT%H%M%SZ') echo 20261202T190000Z ;;
    '-u +%Y%m%dT%H%M%S') echo 20261202T190000 ;;
    *) command date "$@" ;;
  esac
}

defs="$(sed -n '/^get_unique_stamp()/,/^}/p' "$ROOT/deploy/scripts/restore-live.sh")"
[[ "$defs" == *'get_unique_stamp()'* ]] || die "get_unique_stamp() not found in restore-live.sh"
eval "$defs"

export DB=homeerp FILES_DIR="$TEST_DIR/files"
mkdir -p "$FILES_DIR"

expect() { # <label> <expected stamp>
  local got; got="$(get_unique_stamp)"
  if [[ "$got" == "$2" ]]; then echo "ok   $1: $got"
  else echo "FAIL $1: expected $2, got $got"; exit 1; fi
}

echo "Testing BKP-021: timestamp collision detection"
expect "no collision keeps the plain stamp" 20261202T190000Z
mkdir "$FILES_DIR/.restore-staging-20261202T190000Z"
expect "a staging directory gives the next stamp" 20261202T190000Z-1
mkdir "$FILES_DIR/.pre-restore-20261202T190000Z-1"
expect "a pre-restore directory gives the one after" 20261202T190000Z-2
echo "All BKP-021 collision tests passed."
