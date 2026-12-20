#!/usr/bin/env bash
# Regression tests for BKP-021: Timestamp collision detection
# Tests the actual get_unique_stamp() function from restore-live.sh
# Uses file/directory collisions and mocked db_state

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="$SCRIPT_DIR/deploy"
TEST_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$TEST_DIR"
}
trap cleanup EXIT

echo "BKP-021 Regression Tests: Collision Detection"
echo ""

# Setup production environment
export DB="homeerp_test"
export FILES_DIR="$TEST_DIR/files"
mkdir -p "$FILES_DIR"

# Define die function
die() {
  echo "ERROR: $*" >&2
  exit 1
}

# Mock date to return fixed timestamp
date() {
  if [[ "${1:-}" == "-u" && "${2:-}" == "+%Y%m%dT%H%M%SZ" ]]; then
    echo "20261202T190000Z"
  else
    /bin/date "$@"
  fi
}

# Mock db_state - returns 1 (not exists) unless specifically configured
_collision_restore_db="none"
_collision_prerestore_db="none"
_pg_error_restore="false"
_pg_error_prerestore="false"

db_state() {
  local db="$1"

  if [[ "$db" == "$_collision_restore_db" ]]; then
    return 0  # Exists
  fi
  if [[ "$db" == "$_collision_prerestore_db" ]]; then
    return 0  # Exists
  fi
  if [[ "$_pg_error_restore" == "true" && "$db" == homeerp_test_restore_* ]]; then
    return 2  # PostgreSQL error
  fi
  if [[ "$_pg_error_prerestore" == "true" && "$db" == homeerp_test_pre_restore_* ]]; then
    return 2  # PostgreSQL error
  fi

  return 1  # Doesn't exist
}

# Source the actual function from production
defs="$(sed -n '/^get_unique_stamp()/,/^}/p' "$DEPLOY_DIR/scripts/restore-live.sh")"
[[ "$defs" == *'get_unique_stamp()'* ]] || { echo "✗ FAILED: get_unique_stamp() not found in restore-live.sh"; exit 1; }
eval "$defs"

echo "✅ TEST 1: Normal operation (no collisions)"
_collision_restore_db="none"
_collision_prerestore_db="none"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
STAMP1="$output"
[[ $rc -eq 0 ]] || { echo "   ✗ FAILED: Exit code $rc"; exit 1; }
[[ "$STAMP1" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "   ✗ FAILED: Invalid format: $STAMP1"; exit 1; }
echo "   Generated: $STAMP1"
echo "   ✓ Normal operation works"
echo ""

echo "✅ TEST 2: Restore database collision detection"
# Simulate restore database exists
_collision_restore_db="homeerp_test_restore_$STAMP1"
_collision_prerestore_db="none"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
STAMP2="$output"
[[ $rc -eq 0 ]] || { echo "   ✗ FAILED: Exit code $rc"; exit 1; }
[[ "$STAMP2" != "$STAMP1" ]] || { echo "   ✗ FAILED: Should detect restore DB collision"; exit 1; }
echo "   Different timestamp: $STAMP2"
echo "   ✓ Restore database collision detected"
echo ""

echo "✅ TEST 3: Pre-restore database collision detection"
# Simulate pre-restore database exists
_collision_restore_db="none"
_collision_prerestore_db="homeerp_test_pre_restore_$STAMP1"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
STAMP3="$output"
[[ $rc -eq 0 ]] || { echo "   ✗ FAILED: Exit code $rc"; exit 1; }
[[ "$STAMP3" != "$STAMP1" ]] || { echo "   ✗ FAILED: Should detect pre-restore DB collision"; exit 1; }
echo "   Different timestamp: $STAMP3"
echo "   ✓ Pre-restore database collision detected"
echo ""

echo "✅ TEST 4: Directory collision detection"
# Simulate .restore-staging directory exists
_collision_restore_db="none"
_collision_prerestore_db="none"
mkdir -p "$FILES_DIR/.restore-staging-$STAMP1"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
STAMP4="$output"
[[ $rc -eq 0 ]] || { echo "   ✗ FAILED: Exit code $rc"; exit 1; }
[[ "$STAMP4" != "$STAMP1" ]] || { echo "   ✗ FAILED: Should detect directory collision"; exit 1; }
echo "   Different timestamp: $STAMP4"
echo "   ✓ Directory collision detected"
echo ""

echo "✅ TEST 5: PostgreSQL error on restore database"
_collision_restore_db="none"
_collision_prerestore_db="none"
_pg_error_restore="true"
_pg_error_prerestore="false"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
[[ $rc -ne 0 ]] || { echo "   ✗ FAILED: Should have non-zero exit"; exit 1; }
echo "$output" | grep -q "não foi possível consultar o PostgreSQL" || { echo "   ✗ FAILED: Expected error message"; echo "Got: $output"; exit 1; }
echo "   ✓ PostgreSQL error detected and handled"
echo ""

echo "✅ TEST 6: PostgreSQL error on pre-restore database"
_pg_error_restore="false"
_pg_error_prerestore="true"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
[[ $rc -ne 0 ]] || { echo "   ✗ FAILED: Should have non-zero exit"; exit 1; }
echo "$output" | grep -q "não foi possível consultar o PostgreSQL" || { echo "   ✗ FAILED: Expected error message"; exit 1; }
echo "   ✓ PostgreSQL error on pre-restore detected"
echo ""

echo "✅ TEST 7: a collision stamp still names a copy that recovery recognises"
# A collision gives a stamp with a suffix (-N). The copy regex in lib.sh must
# accept it, or check_interrupted_state does not see that copy.
_collision_restore_db="homeerp_test_restore_$STAMP1"
_collision_prerestore_db="none"
_pg_error_restore="false"
_pg_error_prerestore="false"
rc=0; output=$(get_unique_stamp 2>&1) || rc=$?
STAMP7="$output"
[[ $rc -eq 0 ]] || { echo "   ✗ FAILED: Exit code $rc"; exit 1; }
[[ "$STAMP7" != "$STAMP1" ]] || { echo "   ✗ FAILED: Expected a collision stamp"; exit 1; }
defs="$(sed -n '/^pre_restore_where()/p' "$DEPLOY_DIR/scripts/lib.sh")"
[[ "$defs" == *'pre_restore_where()'* ]] || { echo "✗ FAILED: pre_restore_where() not found in lib.sh"; exit 1; }
eval "$defs"
copy_sql="$(pre_restore_where homeerp_test)"
copy_re="${copy_sql#*\'}"; copy_re="${copy_re%\'}"
[[ "homeerp_test_pre_restore_$STAMP1" =~ $copy_re ]] || { echo "   ✗ FAILED: Plain copy name not recognised"; exit 1; }
[[ "homeerp_test_pre_restore_$STAMP7" =~ $copy_re ]] || { echo "   ✗ FAILED: Collision copy '$STAMP7' not recognised by recovery regex"; exit 1; }
echo "   Collision stamp: $STAMP7"
echo "   ✓ Collision copy recognised"
echo ""

echo "✅ All BKP-021 regression tests passed!"
echo ""
echo "Tested scenarios:"
echo "  - Normal operation (no collisions)"
echo "  - Restore database collision"
echo "  - Pre-restore database collision"
echo "  - Directory collision"
echo "  - PostgreSQL error on restore database"
echo "  - PostgreSQL error on pre-restore database"
